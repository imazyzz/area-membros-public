import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { createTestDb } from "./db";
import { nextEmail, purchase, seedCommerce } from "./commerce-fixtures";

let t: Awaited<ReturnType<typeof createTestDb>>;
const me = { current: "" };
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({}) }));
vi.mock("@/db", () => ({ getDb: () => t.db }));
vi.mock("@/server/session", () => ({ requireMember: async () => ({ user: { id: me.current }, locale: "pt-BR", product: {} }) }));
vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-with-at-least-32-characters!");
vi.stubEnv("BETTER_AUTH_URL", "https://membros.example.test");
vi.stubEnv("EMAIL_FROM", "Fallback <fallback@example.test>");
vi.stubEnv("CAKTO_CLIENT_ID", "cid");
vi.stubEnv("CAKTO_CLIENT_SECRET", "csecret");

const { processInternalEvent } = await import("@/server/commerce");
const { cancelMySubscription } = await import("@/server/subscriptions");
const { resetCaktoTokenCache, caktoToken, caktoCancelSubscription } = await import("@/server/gateways/cakto/api");

const NEXT = new Date("2026-12-01T00:00:00Z");
let k = 0;

async function newSub() {
  const externalId = `cx-${++k}`;
  const email = nextEmail();
  await processInternalEvent(
    purchase({ email, externalOfferId: "o-sub", subscription: { externalId, nextChargeAt: NEXT } }),
    { after: () => {} },
  );
  const [sub] = await t.db.select().from(s.subscriptions).where(eq(s.subscriptions.externalId, externalId));
  return sub!;
}
const reload = async (id: string) => (await t.db.select().from(s.subscriptions).where(eq(s.subscriptions.id, id)))[0]!;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const TOKEN = { access_token: "tok", expires_in: 36000, token_type: "Bearer", scope: "subscriptions write" };
const fetchMock = vi.fn();
const urls = () => fetchMock.mock.calls.map((c) => String(c[0]));

beforeAll(async () => {
  t = await createTestDb();
  await seedCommerce(t.db);
});
afterAll(() => t.close());
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  resetCaktoTokenCache();
});

describe("cancelMySubscription", () => {
  it("other user's subscription: error, no fetch", async () => {
    const sub = await newSub();
    me.current = "someone-else";
    expect(await cancelMySubscription(sub.id)).toEqual({ error: "cancel.notAllowed" });
    expect(await cancelMySubscription("not-a-uuid")).toEqual({ error: "cancel.notAllowed" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await reload(sub.id)).status).toBe("active");
  });

  it("own active: token + cancel with Bearer, local canceled, accessUntil = nextChargeAt", async () => {
    const sub = await newSub();
    me.current = sub.userId;
    fetchMock.mockResolvedValueOnce(json(200, TOKEN)).mockResolvedValueOnce(json(200, { detail: "ok", status: "canceled" }));
    expect(await cancelMySubscription(sub.id)).toEqual({ accessUntil: NEXT });
    expect(urls()).toEqual([
      "https://api.cakto.com.br/public_api/token/",
      `https://api.cakto.com.br/public_api/subscriptions/${sub.externalId}/cancel/`,
    ]);
    expect(fetchMock.mock.calls[0]![1].body.toString()).toBe("client_id=cid&client_secret=csecret");
    expect(fetchMock.mock.calls[1]![1].headers.Authorization).toBe("Bearer tok");
    expect(await reload(sub.id)).toMatchObject({ status: "canceled", accessUntil: NEXT });
  });

  it("Cakto 401 twice: cancel.failed, nothing changes", async () => {
    const sub = await newSub();
    me.current = sub.userId;
    fetchMock.mockImplementation(async (u: string) => (u.endsWith("/token/") ? json(200, TOKEN) : json(401, { detail: "x" })));
    expect(await cancelMySubscription(sub.id)).toEqual({ error: "cancel.failed" });
    expect(urls().filter((u) => u.endsWith("/token/"))).toHaveLength(2);
    expect((await reload(sub.id)).status).toBe("active");
  });

  it("token is reused across two cancels", async () => {
    const a = await newSub();
    const b = await newSub();
    me.current = a.userId;
    fetchMock.mockImplementation(async (u: string) => (u.endsWith("/token/") ? json(200, TOKEN) : json(200, { detail: "ok", status: "canceled" })));
    await cancelMySubscription(a.id);
    me.current = b.userId;
    await cancelMySubscription(b.id);
    expect(urls().filter((u) => u.endsWith("/token/"))).toHaveLength(1);
  });

  it("401 once: token refreshed, then success", async () => {
    const sub = await newSub();
    me.current = sub.userId;
    fetchMock
      .mockResolvedValueOnce(json(200, TOKEN))
      .mockResolvedValueOnce(json(401, { detail: "x" }))
      .mockResolvedValueOnce(json(200, { ...TOKEN, access_token: "tok2" }))
      .mockResolvedValueOnce(json(200, { detail: "ok", status: "canceled" }));
    expect(await cancelMySubscription(sub.id)).toEqual({ accessUntil: NEXT });
    expect(fetchMock.mock.calls[3]![1].headers.Authorization).toBe("Bearer tok2");
  });

  it("400 with local canceled meanwhile (webhook race): ok; 400 with local active: failed", async () => {
    const sub = await newSub();
    me.current = sub.userId;
    fetchMock.mockImplementation(async (u: string) => (u.endsWith("/token/") ? json(200, TOKEN) : json(400, { detail: "already canceled" })));
    expect(await cancelMySubscription(sub.id)).toEqual({ error: "cancel.contactSupport" });
    expect((await reload(sub.id)).status).toBe("active");
    resetCaktoTokenCache();
    fetchMock.mockImplementation(async (u: string) => {
      if (u.endsWith("/token/")) return json(200, TOKEN);
      await processInternalEvent(
        { type: "subscription_canceled", gateway: "cakto", subscriptionExternalId: sub.externalId, at: new Date(), nextChargeAt: NEXT },
        { after: () => {} },
      );
      return json(400, { detail: "already canceled" });
    });
    expect(await cancelMySubscription(sub.id)).toEqual({ accessUntil: NEXT });
  });

  it("status canceled locally: notAllowed, no fetch", async () => {
    const sub = await newSub();
    me.current = sub.userId;
    await t.db.update(s.subscriptions).set({ status: "canceled" }).where(eq(s.subscriptions.id, sub.id));
    expect(await cancelMySubscription(sub.id)).toEqual({ error: "cancel.notAllowed" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("404 from Cakto: contactSupport, nothing changes", async () => {
    const sub = await newSub();
    me.current = sub.userId;
    fetchMock.mockImplementation(async (u: string) => (u.endsWith("/token/") ? json(200, TOKEN) : json(404, { detail: "nf" })));
    expect(await cancelMySubscription(sub.id)).toEqual({ error: "cancel.contactSupport" });
    expect((await reload(sub.id)).status).toBe("active");
  });
});

describe("caktoToken", () => {
  it("parallel cold callers share one token fetch", async () => {
    fetchMock.mockImplementation(async () => json(200, TOKEN));
    const [a, b] = await Promise.all([caktoToken(), caktoToken()]);
    expect([a, b]).toEqual(["tok", "tok"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a 401 for an old token does not discard a newer cached one", async () => {
    let issued = 0;
    let cancels = 0;
    fetchMock.mockImplementation(async (u: string) => {
      if (u.endsWith("/token/")) return json(200, { ...TOKEN, access_token: `tok${++issued}` });
      cancels++;
      if (cancels === 1) {
        // Meanwhile another request rotates the cache to a newer token.
        resetCaktoTokenCache();
        await caktoToken();
        return json(401, {});
      }
      return json(200, { detail: "ok" });
    });
    expect(await caktoCancelSubscription("x")).toEqual({ ok: true });
    // tok1 failed, tok2 was cached by the other request and survived: no third token.
    expect(issued).toBe(2);
    expect(await caktoToken()).toBe("tok2");
  });
});
