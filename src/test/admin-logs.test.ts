import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { createTestDb } from "./db";

let t: Awaited<ReturnType<typeof createTestDb>>;
const requestHeaders = { current: new Headers() };
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => requestHeaders.current, cookies: async () => ({}) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/db", () => ({ getDb: () => t.db }));
vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-with-at-least-32-characters!");
vi.stubEnv("BETTER_AUTH_URL", "https://membros.example.test");
vi.stubEnv("EMAIL_FROM", "Fallback <fallback@example.test>");

const { getAuth } = await import("@/server/auth");
const { reprocessWebhookEvent } = await import("@/server/admin/logs");
const { listWebhookEvents, getWebhookEvent, listAudit, countStuckWebhooks, maskSecrets, listBuyersWithoutPassword } = await import("@/server/admin/logs-read");
const { handleWebhook } = await import("@/server/webhooks");
const { createHmac } = await import("node:crypto");
const { readFileSync } = await import("node:fs");

const PASSWORD = "senha-forte-de-teste-123";
const NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };
let n = 0;
async function signedIn(extra: Partial<typeof s.user.$inferInsert> = {}, twoFactor = false) {
  const id = `l${++n}`;
  const email = `logs${n}@example.test`;
  await t.db.insert(s.user).values({ id, name: `L ${n}`, email, ...extra });
  const password = await (await getAuth().$context).password.hash(PASSWORD);
  await t.db.insert(s.account).values({ id: `la${n}`, accountId: id, providerId: "credential", userId: id, password });
  const { headers } = await getAuth().api.signInEmail({ body: { email, password: PASSWORD }, returnHeaders: true });
  requestHeaders.current = new Headers({ cookie: (headers.get("set-cookie") ?? "").split(";")[0] ?? "" });
  if (twoFactor) await t.db.update(s.user).set({ twoFactorEnabled: true }).where(eq(s.user.id, id));
  return { id, email };
}

const NOW = new Date("2026-11-04T12:00:00Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000);
const ev = (over: Partial<typeof s.webhookEvents.$inferInsert>) => ({
  gateway: "cakto", externalId: `x-${++n}`, eventType: "purchase_approved", payload: {}, status: "ok" as const, ...over,
});

beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());

describe("maskSecrets", () => {
  it("masks secret/token/password/client_secret at any depth, leaves the rest", () => {
    const input = { secret: "a", n: 1, d: { token: "b", list: [{ password: "c", ok: "keep", client_secret: "d" }] } };
    expect(maskSecrets(input)).toEqual({ secret: "***", n: 1, d: { token: "***", list: [{ password: "***", ok: "keep", client_secret: "***" }] } });
    expect(maskSecrets("x")).toBe("x");
    expect(maskSecrets(null)).toBeNull();
  });
});

describe("readers", () => {
  it("getWebhookEvent masks secret and nested token; unknown/bad id -> null", async () => {
    const [row] = await t.db.insert(s.webhookEvents).values(ev({ payload: { secret: "abc", data: { token: "t", id: "1" } } })).returning();
    const got = await getWebhookEvent(row!.id);
    expect(got!.payload).toEqual({ secret: "***", data: { token: "***", id: "1" } });
    expect(await getWebhookEvent("00000000-0000-4000-8000-000000000009")).toBeNull();
    expect(await getWebhookEvent("not-a-uuid")).toBeNull();
  });

  it("countStuckWebhooks counts only received older than 5 min", async () => {
    await t.db.delete(s.webhookEvents).where(sql`true`);
    await t.db.insert(s.webhookEvents).values([
      ev({ status: "received", receivedAt: ago(6) }),
      ev({ status: "received", receivedAt: ago(4) }),
      ev({ status: "ok", receivedAt: ago(60) }),
      ev({ status: "error", receivedAt: ago(60) }),
    ]);
    expect(await countStuckWebhooks(NOW)).toBe(1);
  });

  it("listWebhookEvents: 50/page newest first, filter whitelisted, bad params clamped", async () => {
    await t.db.delete(s.webhookEvents).where(sql`true`);
    await t.db.insert(s.webhookEvents).values(Array.from({ length: 55 }, (_, i) => ev({ receivedAt: ago(i), status: i === 0 ? "error" : "ok" })));
    const p1 = await listWebhookEvents({ page: 1 });
    expect(p1.rows).toHaveLength(50);
    expect(p1.rows[0]!.receivedAt.getTime()).toBeGreaterThan(p1.rows[49]!.receivedAt.getTime());
    expect((await listWebhookEvents({ page: 2 })).rows).toHaveLength(5);
    for (const bad of [0, -3, Number.NaN, 1.5, 1e9]) expect((await listWebhookEvents({ page: bad })).page).toBeGreaterThanOrEqual(1);
    expect((await listWebhookEvents({ page: 1e9 })).page).toBeLessThanOrEqual(1000);
    expect((await listWebhookEvents({ status: "error", page: 1 })).rows).toHaveLength(1);
    expect((await listWebhookEvents({ status: "bogus; drop", page: 1 })).rows).toHaveLength(50);
  });

  it("listAudit joins actor and target emails", async () => {
    await t.db.insert(s.user).values([{ id: "act", name: "A", email: "act@example.test" }, { id: "tgt", name: "T", email: "tgt@example.test" }]);
    await t.db.insert(s.auditLog).values({ actorId: "act", action: "x", targetUserId: "tgt", details: { a: 1 } });
    const { rows } = await listAudit({ page: 1 });
    expect(rows[0]).toMatchObject({ action: "x", actorEmail: "act@example.test", targetEmail: "tgt@example.test" });
  });
});

describe("reprocessWebhookEvent", () => {
  const audits = () => t.db.select().from(s.auditLog).where(eq(s.auditLog.action, "reprocess_webhook"));

  it("member -> 404, nothing written", async () => {
    const [row] = await t.db.insert(s.webhookEvents).values(ev({})).returning();
    await signedIn();
    await expect(reprocessWebhookEvent({ id: row!.id })).rejects.toMatchObject(NOT_FOUND);
    expect(await audits()).toHaveLength(0);
  });

  it("admin: ok event does not duplicate entitlements; audit written; invalid input rejected; missing -> not_found", async () => {
    const { seedCommerce } = await import("./commerce-fixtures");
    await seedCommerce(t.db);
    process.env.CAKTO_WEBHOOK_SECRET = "test-cakto-secret";
    await t.db.delete(s.webhookEvents).where(sql`true`);
    const raw = readFileSync("src/test/fixtures/cakto/purchase_approved.json", "utf8");
    await t.db.update(s.gatewayOffers).set({ externalOfferId: "demo001" }).where(eq(s.gatewayOffers.externalOfferId, "o-main"));
    const ts = Math.floor(Date.now() / 1000);
    const sig = `v1=${createHmac("sha256", "test-cakto-secret").update(`${ts}.${raw}`).digest("hex")}`;
    const h = new Headers({ "x-cakto-timestamp": String(ts), "x-cakto-signature": sig });
    expect(await handleWebhook("cakto", raw, h, { after: () => {} })).toEqual({ status: 200 });
    const ev1 = (await t.db.select().from(s.webhookEvents).where(eq(s.webhookEvents.status, "ok")))[0]!;
    const before = (await t.db.select().from(s.entitlements)).length;
    expect(before).toBeGreaterThan(0);

    const admin = await signedIn({ role: "admin" }, true);
    expect(await reprocessWebhookEvent({ id: ev1.id })).toMatchObject({ status: "ok" });
    expect((await t.db.select().from(s.entitlements)).length).toBe(before);
    const [a] = await audits();
    expect(a).toMatchObject({ actorId: admin.id, details: { eventId: ev1.id, result: "ok" } });
    expect(await reprocessWebhookEvent({ id: "nope" })).toEqual({ error: "invalid_input" });
    expect(await reprocessWebhookEvent({ id: "00000000-0000-4000-8000-000000000009" })).toEqual({ error: "webhook.notFound" });
  });
});

describe("listBuyersWithoutPassword", () => {
  it("active entitlement + no credential + created over 1 h ago; nothing else", async () => {
    const { DEFAULT_THEME } = await import("@/theme/tokens");
    const [p] = await t.db.insert(s.products).values({ slug: "np", name: "NP", hosts: [], theme: DEFAULT_THEME }).returning();
    const [o] = await t.db.insert(s.offerables).values({ productId: p!.id, slug: "np-main", name: "NP", kind: "main" }).returning();
    const person = async (id: string, createdAt: Date, opts: { status?: string; password?: boolean; entitled?: boolean } = {}) => {
      await t.db.insert(s.user).values({ id, name: id, email: `${id}@example.test`, createdAt });
      if (opts.entitled !== false) await t.db.insert(s.entitlements).values({ userId: id, offerableId: o!.id, source: "webhook", status: opts.status ?? "active" });
      if (opts.password) await t.db.insert(s.account).values({ id: `acc-${id}`, accountId: id, providerId: "credential", userId: id, password: "x" });
    };
    await person("np-stale", ago(61));
    await person("np-fresh", ago(30));
    await person("np-has-pw", ago(120), { password: true });
    await person("np-revoked", ago(120), { status: "revoked" });
    await person("np-no-access", ago(120), { entitled: false });
    expect(await listBuyersWithoutPassword(NOW)).toEqual([{ id: "np-stale", name: "np-stale", email: "np-stale@example.test" }]);
  });
});
