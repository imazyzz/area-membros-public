import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import * as s from "@/db/schema";
import { createTestDb } from "./db";

// requireAdmin's own behaviours (member/no session → 404, no 2FA → /admin/seguranca, 2FA → ok) live in auth.test.ts.

let t: Awaited<ReturnType<typeof createTestDb>>;
const requestHeaders = { current: new Headers() };
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => requestHeaders.current, cookies: async () => ({}) }));
vi.mock("@/db", () => ({ getDb: () => t.db }));
vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-with-at-least-32-characters!");
vi.stubEnv("BETTER_AUTH_URL", "https://membros.example.test");

const { getAuth } = await import("@/server/auth");
const { adminAction } = await import("@/server/admin/action");
const { audit } = await import("@/server/admin/audit");
const { countRecentWebhookErrors } = await import("@/server/admin/logs-read");
const { requireAdmin } = await import("@/server/session");

const PASSWORD = "senha-forte-de-teste-123";
let n = 0;

async function signedIn(extra: Partial<typeof s.user.$inferInsert> = {}, twoFactor = false) {
  const id = `g${++n}`;
  const email = `guard${n}@example.test`;
  await t.db.insert(s.user).values({ id, name: `Guard ${n}`, email, ...extra });
  const password = await (await getAuth().$context).password.hash(PASSWORD);
  await t.db.insert(s.account).values({ id: `ga${n}`, accountId: id, providerId: "credential", userId: id, password });
  const { headers } = await getAuth().api.signInEmail({ body: { email, password: PASSWORD }, returnHeaders: true });
  requestHeaders.current = new Headers({ cookie: (headers.get("set-cookie") ?? "").split(";")[0] ?? "" });
  // Turned on after sign-in so no TOTP step is needed; guards re-read it from the DB.
  if (twoFactor) await t.db.update(s.user).set({ twoFactorEnabled: true }).where(eq(s.user.id, id));
  return id;
}

beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());
beforeEach(() => {
  requestHeaders.current = new Headers();
});

describe("adminAction", () => {
  const fn = vi.fn(async (input: { id: string }, ctx: { admin: { user: { id: string } } }) => `${input.id}:${ctx.admin.user.id}`);
  const action = adminAction(z.object({ id: z.string().min(1) }), fn);

  it("member gets notFound and fn never runs", async () => {
    await signedIn();
    await expect(action({ id: "x" })).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
    expect(fn).not.toHaveBeenCalled();
  });

  it("checks the admin before the input: member with bad input still gets 404", async () => {
    await signedIn();
    await expect(action("lixo")).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
  });

  it("no session gets notFound", async () => {
    await expect(action({ id: "x" })).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
    expect(fn).not.toHaveBeenCalled();
  });

  it("admin without 2FA is redirected to /admin/seguranca", async () => {
    await signedIn({ role: "admin" });
    await expect(action({ id: "x" })).rejects.toMatchObject({ digest: expect.stringContaining("/admin/seguranca") });
    expect(fn).not.toHaveBeenCalled();
  });

  it("admin with invalid input gets { error: 'invalid_input' } and fn never runs", async () => {
    await signedIn({ role: "admin" }, true);
    expect(await action({ id: "" })).toEqual({ error: "invalid_input" });
    expect(await action(null)).toEqual({ error: "invalid_input" });
    expect(fn).not.toHaveBeenCalled();
  });

  it("admin with 2FA and valid input runs fn with the admin", async () => {
    const id = await signedIn({ role: "admin" }, true);
    expect(await action({ id: "x" })).toBe(`x:${id}`);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

// The otpauth URI carries the secret in base32; generateTOTP wants the raw secret.
function base32Decode(text: string): string {
  const bits = [...text.replace(/=+$/, "")].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  return String.fromCharCode(...(bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
}

describe("2FA for admins", () => {
  const disable = () =>
    getAuth().api.disableTwoFactor({ headers: requestHeaders.current, body: { password: PASSWORD } });
  const enabled = async (id: string) =>
    (await t.db.select().from(s.user).where(eq(s.user.id, id)))[0]?.twoFactorEnabled;

  it("admin cannot disable 2FA", async () => {
    const id = await signedIn({ role: "admin" }, true);
    await expect(disable()).rejects.toMatchObject({ body: { code: "ADMIN_2FA_REQUIRED" } });
    expect(await enabled(id)).toBe(true);
  });

  it("enabling 2FA through the real endpoints revokes the password-only sessions", async () => {
    const id = await signedIn({ role: "admin" });
    const old = requestHeaders.current;
    const [email] = (await t.db.select({ e: s.user.email }).from(s.user).where(eq(s.user.id, id))).map((r) => r.e);
    const { headers: h2 } = await getAuth().api.signInEmail({ body: { email: email!, password: PASSWORD }, returnHeaders: true });
    const current = new Headers({ cookie: (h2.get("set-cookie") ?? "").split(";")[0] ?? "" });
    // Make the old session the newest so the MAX_SESSIONS prune cannot be what removes it.
    const [oldRow] = await t.db.select().from(s.session).where(eq(s.session.userId, id)).orderBy(s.session.createdAt);
    await t.db.update(s.session).set({ createdAt: new Date(Date.now() + 60_000) }).where(eq(s.session.id, oldRow!.id));

    const enabledRes = await getAuth().api.enableTwoFactor({ headers: current, body: { password: PASSWORD } });
    const totpURI = "totpURI" in enabledRes ? enabledRes.totpURI : "";
    const { code } = await getAuth().api.generateTOTP({ body: { secret: base32Decode(new URL(totpURI).searchParams.get("secret") ?? "") } });
    const { headers: h3 } = await getAuth().api.verifyTOTP({ headers: current, body: { code }, returnHeaders: true });
    const fresh = new Headers({ cookie: (h3.get("set-cookie") ?? "").split(";")[0] ?? "" });

    expect(await enabled(id)).toBe(true);
    expect(await getAuth().api.getSession({ headers: old })).toBeNull();
    expect(await getAuth().api.getSession({ headers: current })).toBeNull();
    expect((await getAuth().api.getSession({ headers: fresh }))?.user.id).toBe(id);
    expect(await t.db.select().from(s.session).where(eq(s.session.userId, id))).toHaveLength(1);
    requestHeaders.current = old;
    await expect(requireAdmin()).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
    requestHeaders.current = fresh;
    expect((await requireAdmin()).user.id).toBe(id);
  });

  it("member can disable 2FA", async () => {
    const id = await signedIn({}, true);
    await disable();
    expect(await enabled(id)).toBe(false);
  });
});

describe("audit and logs-read", () => {
  it("audit writes one row", async () => {
    await audit("admin-1", "test_action", null, { a: 1 });
    const rows = await t.db.select().from(s.auditLog).where(eq(s.auditLog.action, "test_action"));
    expect(rows).toMatchObject([{ actorId: "admin-1", targetUserId: null, details: { a: 1 } }]);
  });

  it("countRecentWebhookErrors counts only errors in the last 24 h", async () => {
    const now = new Date("2026-11-04T12:00:00Z");
    const ev = (externalId: string, status: string, hoursAgo: number) => ({
      gateway: "cakto", externalId, eventType: "x", payload: {}, status,
      receivedAt: new Date(now.getTime() - hoursAgo * 3_600_000),
    });
    await t.db.insert(s.webhookEvents).values([ev("e1", "error", 1), ev("e2", "error", 23), ev("e3", "error", 25), ev("e4", "ok", 1)]);
    expect(await countRecentWebhookErrors(now)).toBe(2);
  });
});

// --- Static guard (Ruling R5) ---

const ROOT = process.cwd();
const ALLOWLIST = ["audit", "adminAction", "SHARING_RULES", "flagSharing", "listSharingFlags", "getSubscriptionDashboard", "listSubscriptions", "getUserSharingFlag", "subscriptionMetrics", "countRecentWebhookErrors", "countStuckWebhooks", "listBuyersWithoutPassword", "listWebhookEvents", "getWebhookEvent", "listAudit", "maskSecrets", "PAGE_SIZE", "WEBHOOK_STATUSES", "searchPeople", "listOfferables", "listModules", "getPerson", "listProducts", "getAdminProduct", "listProductOfferables", "listCaktoOffers",
  "getProductContent", "getAdminModule", "getAdminBanners",
  "localized", "requiredLocalized", "direction", "httpsLink", "getPushStatus", "moveInList", "writeOrder", "productSlug", "moduleWithProduct", "refresh",
  "PURPOSES", "extFor", "mimeFor", "verifyUpload"];

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
  );
const isUseServer = (src: string) => /^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use server["']/.test(src);
const isUseClient = (src: string) => /^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(src);

/** Every `export` line in a module, with the source from that line on (an initializer may continue below). */
const exportsOf = (src: string) =>
  [...src.matchAll(/^[ \t]*export\b[^\n]*/gm)].map((m) => ({ line: m[0].trim(), from: src.slice(m.index) }));
const TYPE_EXPORT = /^\s*export\s+(type|interface)\s/;
const ACTION_EXPORT = /^\s*export\s+const\s+([\w$]+)\s*(?::[^=]+)?=\s*adminAction\(/;
const NAMED_EXPORT = /^\s*export\s+(?:async\s+function\*?|function\*?|const|let|var|class)\s+([\w$]+)/;

/** 'use server' module: only `export type` and `export const <name> = adminAction(…)`. */
const useServerProblems = (file: string, src: string) =>
  exportsOf(src)
    .filter((e) => !TYPE_EXPORT.test(e.from) && !ACTION_EXPORT.test(e.from))
    .map((e) => `${file}: "${e.line}" is not adminAction(...)`);

/** Plain module: types, or named exports on the ALLOWLIST; no default, `*` or `{ … }` re-exports. */
const plainProblems = (file: string, src: string) =>
  exportsOf(src)
    .filter((e) => {
      if (TYPE_EXPORT.test(e.from)) return false;
      const name = NAMED_EXPORT.exec(e.from)?.[1];
      return !name || !ALLOWLIST.includes(name);
    })
    .map((e) => `${file}: "${e.line}" is not in ALLOWLIST`);

describe("static admin guard", () => {
  const rel = (f: string) => relative(ROOT, f);

  it("detects bad exports (checker self-test)", () => {
    const bad = [
      `"use server";`,
      `export async function grant() {}`,
      `export const ok = adminAction(z.object({}), async () => 1);`,
      `export const split =\n  adminAction(z.object({}), async () => 1);`,
      `export const raw = async () => 1;`,
      `export { x };`,
      `export * from "./y";`,
      `export default adminAction;`,
      `  export const indented = 1;`,
      `export type T = 1;`,
    ].join("\n");
    expect(useServerProblems("f.ts", bad)).toEqual([
      'f.ts: "export async function grant() {}" is not adminAction(...)',
      'f.ts: "export const raw = async () => 1;" is not adminAction(...)',
      'f.ts: "export { x };" is not adminAction(...)',
      'f.ts: "export * from "./y";" is not adminAction(...)',
      'f.ts: "export default adminAction;" is not adminAction(...)',
      'f.ts: "export const indented = 1;" is not adminAction(...)',
    ]);
    const plain = `export function audit() {}\nexport const leak = 1;\nexport default audit;\nexport { audit as a };\nexport type U = 1;\n`;
    expect(plainProblems("p.ts", plain)).toEqual([
      'p.ts: "export const leak = 1;" is not in ALLOWLIST',
      'p.ts: "export default audit;" is not in ALLOWLIST',
      'p.ts: "export { audit as a };" is not in ALLOWLIST',
    ]);
    expect(isUseServer(`// c\n"use server";`)).toBe(true);
  });

  it("every admin page/layout/route calls requireAdmin(", () => {
    const files = walk(join(ROOT, "src/app/admin")).filter((f) => /(page|layout|route)\.tsx?$/.test(f));
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((f) => !readFileSync(f, "utf8").includes("requireAdmin(")).map(rel)).toEqual([]);
  });

  it("src/server/admin exports only adminAction actions or allowlisted helpers", () => {
    const problems = walk(join(ROOT, "src/server/admin")).flatMap((f) => {
      const src = readFileSync(f, "utf8");
      return isUseServer(src) ? useServerProblems(rel(f), src) : plainProblems(rel(f), src);
    });
    expect(problems).toEqual([]);
  });

  it("no 'use server' anywhere under src/app/admin (actions live in src/server/admin)", () => {
    const files = walk(join(ROOT, "src/app/admin"));
    expect(files.filter((f) => /["']use server["']/.test(readFileSync(f, "utf8"))).map(rel)).toEqual([]);
  });

  it("admin template/default/loading/not-found/error files import nothing from @/server or @/db", () => {
    const files = walk(join(ROOT, "src/app/admin")).filter((f) => /(template|default|loading|not-found|error)\.tsx?$/.test(f));
    expect(files.filter((f) => /from\s+["']@\/(server|db)\b/.test(readFileSync(f, "utf8"))).map(rel)).toEqual([]);
  });

  it("admin client components import from src/server only 'use server' modules", () => {
    const problems = walk(join(ROOT, "src/app/admin")).flatMap((f) => {
      const src = readFileSync(f, "utf8");
      if (!isUseClient(src)) return [];
      return [...src.matchAll(/from\s+["']@\/server\/([^"']+)["']/g)].flatMap(([, mod]) => {
        const base = join(ROOT, "src/server", mod ?? "");
        const target = [`${base}.ts`, `${base}.tsx`, join(base, "index.ts")].find((p) => {
          try { return readFileSync(p, "utf8"); } catch { return false; }
        });
        return target && isUseServer(readFileSync(target, "utf8")) ? [] : [`${rel(f)} imports @/server/${mod}`];
      });
    });
    expect(problems).toEqual([]);
  });
});
