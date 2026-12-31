import { createHash, createHmac, createPublicKey, randomUUID, verify, type JsonWebKey } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { createTestDb } from "@/test/db";

let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({}) }));
vi.mock("@/db", () => ({ getDb: () => t.db }));
vi.stubEnv("BETTER_AUTH_SECRET", "mcp-test-secret-with-at-least-32-characters!");
vi.stubEnv("BETTER_AUTH_URL", "https://mcp.example.test");
vi.stubEnv("ADMIN_HOST", "");
const { getAuth } = await import("@/server/auth");
const { authorizeMcpActor, revokeMcpConnections } = await import("./authorization");
const ORIGIN = "https://mcp.example.test";
const RESOURCE = `${ORIGIN}/api/mcp`;
const REDIRECT = "http://127.0.0.1:49153/callback";
const PASSWORD = "senha-forte-de-teste-123";
const VERIFIER = "pkce-test-verifier-with-at-least-43-characters-123456789";

class Browser {
  cookies = new Map<string, string>();
  async request(path: string, body?: Record<string, unknown>, form = false) {
    const headers = new Headers({ origin: ORIGIN, accept: "application/json" });
    if (this.cookies.size) headers.set("cookie", [...this.cookies].map(([key, value]) => `${key}=${value}`).join("; "));
    if (body) headers.set("content-type", form ? "application/x-www-form-urlencoded" : "application/json");
    const response = await getAuth().handler(new Request(new URL(path, `${ORIGIN}/api/auth/`), {
      method: body ? "POST" : "GET", headers,
      body: body ? form ? new URLSearchParams(body as Record<string, string>).toString() : JSON.stringify(body) : undefined,
    }));
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(";")[0]!;
      const separator = pair.indexOf("=");
      this.cookies.set(pair.slice(0, separator), pair.slice(separator + 1));
    }
    return response;
  }
}

async function createUser(role = "admin") {
  const id = randomUUID();
  const email = `${id}@example.test`;
  await t.db.insert(s.user).values({ id, name: "OAuth test", email, role });
  const password = await (await getAuth().$context).password.hash(PASSWORD);
  await t.db.insert(s.account).values({ id: randomUUID(), accountId: id, userId: id, providerId: "credential", password });
  return { id, email };
}

function totp(uri: string) {
  const secret = new URL(uri).searchParams.get("secret")!;
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...secret.replace(/=+$/, "")].map((char) => alphabet.indexOf(char).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac("sha1", key).update(counter).digest();
  const offset = hash[hash.length - 1]! & 15;
  return ((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0");
}

async function signedIn(role = "admin", twoFactor = true) {
  const actor = await createUser(role);
  const browser = new Browser();
  expect((await browser.request("sign-in/email", { email: actor.email, password: PASSWORD })).status).toBe(200);
  let totpURI = "";
  if (twoFactor) {
    const enrollment = await browser.request("two-factor/enable", { password: PASSWORD });
    expect(enrollment.status).toBe(200);
    ({ totpURI } = await enrollment.json());
    expect((await browser.request("two-factor/verify-totp", { code: totp(totpURI) })).status).toBe(200);
  }
  return { ...actor, browser, totpURI };
}

async function register() {
  const response = await new Browser().request("oauth2/register", {
    client_name: "Integration test CLI", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
    scope: "products:read offline_access",
  });
  expect(response.status).toBe(201);
  return response.json() as Promise<{ client_id: string }>;
}

function authorizePath(clientId: string, changes: Record<string, string | null> = {}) {
  const query = new URLSearchParams({
    client_id: clientId, redirect_uri: REDIRECT, response_type: "code", scope: "products:read offline_access",
    resource: RESOURCE, state: "test-state", code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(VERIFIER).digest("base64url"),
  });
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) query.delete(key);
    else query.set(key, value);
  }
  return `oauth2/authorize?${query}`;
}

async function redirectUrl(response: Response) {
  if (response.headers.has("location")) return new URL(response.headers.get("location")!);
  const body = await response.json();
  expect(body.redirect).toBe(true);
  return new URL(body.url);
}

async function codeFor(browser: Browser, clientId: string, accept = true) {
  const authorization = await browser.request(authorizePath(clientId));
  expect(authorization.status).toBeLessThan(400);
  const consent = await redirectUrl(authorization);
  expect(consent.pathname).toBe("/admin/integracoes/autorizar");
  const result = await browser.request("oauth2/consent", { accept, oauth_query: consent.search.slice(1) });
  expect(result.status).toBe(200);
  return redirectUrl(result);
}

async function exchange(clientId: string, code: string, verifier = VERIFIER) {
  return new Browser().request("oauth2/token", {
    grant_type: "authorization_code", client_id: clientId, redirect_uri: REDIRECT,
    code, code_verifier: verifier, resource: RESOURCE,
  }, true);
}

beforeAll(async () => { t = await createTestDb(); });
afterAll(() => t.close());

describe("real MCP OAuth provider flow", () => {
  it("publishes authorization metadata and sends anonymous authorization to login", async () => {
    const metadata = await new Browser().request(".well-known/oauth-authorization-server");
    expect(metadata.status).toBe(200);
    expect(await metadata.json()).toMatchObject({
      authorization_endpoint: `${ORIGIN}/api/auth/oauth2/authorize`,
      registration_endpoint: `${ORIGIN}/api/auth/oauth2/register`,
      code_challenge_methods_supported: ["S256"],
    });
    const client = await register();
    const login = await redirectUrl(await new Browser().request(authorizePath(client.client_id)));
    expect(login.pathname).toBe("/entrar");
    expect(login.searchParams.get("sig")).toBeTruthy();
  });

  it("enrolls real TOTP, consents with PKCE, verifies JWT signature, refreshes and revokes", async () => {
    const actor = await signedIn();
    const client = await register();
    expect((await actor.browser.request("sign-out", {})).status).toBe(200);
    const login = await redirectUrl(await actor.browser.request(authorizePath(client.client_id)));
    expect(login.pathname).toBe("/entrar");
    const passwordStep = await actor.browser.request("sign-in/email", {
      email: actor.email, password: PASSWORD, oauth_query: login.search.slice(1),
    });
    expect(await passwordStep.json()).toMatchObject({ twoFactorRedirect: true });
    const secondFactor = await actor.browser.request("two-factor/verify-totp", {
      code: totp(actor.totpURI), oauth_query: login.search.slice(1),
    });
    expect(secondFactor.status).toBe(200);
    const consent = await redirectUrl(secondFactor);
    expect(consent.pathname).toBe("/admin/integracoes/autorizar");
    const callback = await redirectUrl(await actor.browser.request("oauth2/consent", {
      accept: true, oauth_query: consent.search.slice(1),
    }));
    expect(callback.searchParams.get("state")).toBe("test-state");
    const code = callback.searchParams.get("code")!;
    const response = await exchange(client.client_id, code);
    expect(response.status).toBe(200);
    const token = await response.json();
    expect(token.refresh_token).toBeTruthy();
    const [header, payload, signature] = token.access_token.split(".");
    const keys = await (await new Browser().request("jwks")).json();
    const kid = JSON.parse(Buffer.from(header, "base64url").toString()).kid;
    const jwk = keys.keys.find((key: JsonWebKey & { kid?: string }) => key.kid === kid);
    const key = createPublicKey({ key: jwk, format: "jwk" });
    expect(verify(key.asymmetricKeyType === "ed25519" ? null : "sha256", Buffer.from(`${header}.${payload}`), key,
      Buffer.from(signature, "base64url"))).toBe(true);
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
    expect(claims).toMatchObject({ sub: actor.id, azp: client.client_id, aud: RESOURCE, scope: "products:read offline_access" });
    expect(claims.iss).toBe(`${ORIGIN}/api/auth`);
    expect(claims.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));
    expect(claims.mcp_version).toEqual(expect.any(String));
    expect(await authorizeMcpActor(claims)).toMatchObject({ user: { id: actor.id }, clientId: client.client_id });
    const refreshed = await new Browser().request("oauth2/token", {
      grant_type: "refresh_token", client_id: client.client_id, refresh_token: token.refresh_token, resource: RESOURCE,
    }, true);
    expect(refreshed.status).toBe(200);
    const next = await refreshed.json();
    expect(next.refresh_token).toBeTruthy();
    expect(next.refresh_token).not.toBe(token.refresh_token);
    expect((await new Browser().request("oauth2/revoke", {
      client_id: client.client_id, token: next.refresh_token, token_type_hint: "refresh_token",
    }, true)).status).toBe(200);
    expect((await new Browser().request("oauth2/token", {
      grant_type: "refresh_token", client_id: client.client_id, refresh_token: next.refresh_token, resource: RESOURCE,
    }, true)).status).toBe(400);
    expect((await exchange(client.client_id, code)).status).toBe(400);
    await revokeMcpConnections(actor.id);
    expect(await authorizeMcpActor(claims)).toBeNull();
  });

  it("rejects missing PKCE, unregistered redirects and an incorrect verifier", async () => {
    const actor = await signedIn();
    const client = await register();
    const invalidRequests: Record<string, string | null>[] = [
      { code_challenge: null }, { redirect_uri: "https://evil.example/callback" },
    ];
    for (const changes of invalidRequests) {
      const response = await actor.browser.request(authorizePath(client.client_id, changes));
      if (response.status < 400) expect((await redirectUrl(response)).searchParams.get("error")).toBeTruthy();
      else expect(response.status).toBe(400);
    }
    const callback = await codeFor(actor.browser, client.client_id);
    expect((await exchange(client.client_id, callback.searchParams.get("code")!, `${VERIFIER}-wrong`)).status).toBe(400);
  });

  it("returns access_denied when consent is declined", async () => {
    const actor = await signedIn();
    const client = await register();
    const callback = await codeFor(actor.browser, client.client_id, false);
    expect(callback.searchParams.get("error")).toBe("access_denied");
    expect(callback.searchParams.has("code")).toBe(false);
    expect(await t.db.select().from(s.oauthConsent).where(eq(s.oauthConsent.userId, actor.id))).toHaveLength(0);
  });

  it.each([["member", true], ["admin", false]])("rejects authorization for %s with 2FA %s", async (role, twoFactor) => {
    const actor = await signedIn(role, twoFactor);
    const client = await register();
    const response = await actor.browser.request(authorizePath(client.client_id));
    expect(response.status).toBe(403);
    expect(await t.db.select().from(s.oauthConsent).where(eq(s.oauthConsent.userId, actor.id))).toHaveLength(0);
  });
});
