import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { createTestDb } from "./db";
import { seedCommerce } from "./commerce-fixtures";

let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({}) }));
vi.mock("@/db", () => ({ getDb: () => t.db }));
vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-with-at-least-32-characters!");
vi.stubEnv("BETTER_AUTH_URL", "https://membros.example.test");
vi.stubEnv("EMAIL_FROM", "Fallback <fallback@example.test>");
vi.stubEnv("CAKTO_WEBHOOK_SECRET", "test-cakto-secret");

const { handleWebhook, reprocessWebhook } = await import("@/server/webhooks");
const fx = (n: string) => readFileSync(`src/test/fixtures/cakto/${n}.json`, "utf8");
const NOW = 1_800_000_000_000;
const ts = NOW / 1000;
const sig = (raw: string, secret = "test-cakto-secret") => `v1=${createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex")}`;
const hdrs = (raw: string, secret?: string) => new Headers({ "x-cakto-timestamp": String(ts), "x-cakto-signature": sig(raw, secret) });
const send = (raw: string, secret?: string) => handleWebhook("cakto", raw, hdrs(raw, secret), { now: NOW, after: () => {} });
const events = () => t.db.select().from(s.webhookEvents);
const ents = () => t.db.select().from(s.entitlements);
const users = () => t.db.select().from(s.user);

beforeAll(async () => {
  t = await createTestDb();
  await seedCommerce(t.db);
});
afterAll(() => t.close());

describe("webhook endpoint", () => {
  it("unknown gateway -> 404", async () => {
    expect(await handleWebhook("nope", "{}", new Headers())).toEqual({ status: 404 });
    expect(await events()).toHaveLength(0);
  });

  it("invalid signature -> 401, logged without secret, nothing processed", async () => {
    const raw = fx("purchase_approved");
    expect(await send(raw, "wrong")).toEqual({ status: 401 });
    const [e] = await events();
    expect(e).toMatchObject({ status: "error", error: "invalid_signature", eventType: "purchase_approved" });
    expect(e!.externalId).toMatch(/^invalid:/);
    expect(JSON.stringify(e!.payload)).not.toContain('"secret"');
    expect(await users()).toHaveLength(0);
    expect(await reprocessWebhook(e!.id)).toEqual({ status: "error", error: "not_reprocessable" });
    expect(await send("not json", "wrong")).toEqual({ status: 401 });
    expect((await events()).find((x) => x.eventType === "unknown")!.payload).toEqual({ raw: "not json" });
    const withSecret = JSON.stringify({ secret: "real-cakto-secret", event: "refund", data: { id: "x" } }).replace(":", " :  ");
    expect(await send(withSecret, "wrong")).toEqual({ status: 401 });
    const stored = JSON.stringify((await events()).find((x) => x.eventType === "refund")!.payload);
    expect(stored).not.toContain("real-cakto-secret");
    expect(stored).toContain('\\"secret\\":\\"***\\"');
    await t.db.delete(s.webhookEvents).where(eq(s.webhookEvents.gateway, "cakto"));
  });

  it("unknown offer -> 200, error row; reprocess after registering the offer -> ok", async () => {
    const raw = fx("purchase_approved");
    expect(await send(raw)).toEqual({ status: 200 });
    const [e] = await events();
    expect(e).toMatchObject({ status: "error", error: "unknown_offer:cakto:demo001" });
    expect(e!.processedAt).not.toBeNull();
    expect(JSON.stringify(e!.payload)).not.toContain('"secret"');
    expect(await ents()).toHaveLength(0);

    const [main] = await t.db.select().from(s.offerables).where(eq(s.offerables.slug, "trilha"));
    await t.db.insert(s.gatewayOffers).values({ gateway: "cakto", externalOfferId: "demo001", offerableId: main!.id, locale: "pt-BR", checkoutUrl: "https://pay.test/x" });
    expect(await reprocessWebhook(e!.id, { after: () => {} })).toEqual({ status: "ok" });
    expect((await events())[0]).toMatchObject({ status: "ok", error: null });
    expect(await ents()).toHaveLength(1);
  });

  it("valid -> ok; replay -> still 1 entitlement and 1 row", async () => {
    const body = JSON.parse(fx("purchase_approved"));
    body.data.id = "ord-rep";
    body.data.customer.email = "rep@example.test";
    const raw = JSON.stringify(body);
    const [u0, e0] = [(await users()).length, (await ents()).length];
    expect(await send(raw)).toEqual({ status: 200 });
    expect((await users()).length - u0).toBe(1);
    expect((await ents()).length - e0).toBe(1);
    const row = () => events().then((r) => r.filter((e) => e.externalId === "purchase_approved:ord-rep:"));
    expect((await row())[0]!.status).toBe("ok");
    expect(await send(raw)).toEqual({ status: 200 });
    expect(await row()).toHaveLength(1);
    expect((await ents()).length - e0).toBe(1);
  });

  it("pix_gerado -> ignored", async () => {
    await send(fx("pix_gerado"));
    expect((await events()).find((e) => e.eventType === "pix_gerado")).toMatchObject({ status: "ignored" });
  });

  it("V2 array: bad element is error, good one processed, secret stripped", async () => {
    const body = JSON.parse(fx("purchase_approved_v2_array"));
    body.secret = "topsecret";
    body.data = [{ id: "bad" }, body.data[0]];
    const raw = JSON.stringify(body);
    expect(await send(raw)).toEqual({ status: 200 });
    const rows = await events();
    const bad = rows.find((r) => r.externalId.startsWith("purchase_approved:bad"));
    const good = rows.find((r) => r.externalId === "purchase_approved:ord-1:");
    expect(bad).toMatchObject({ status: "error" });
    expect(bad!.error).toMatch(/^invalid_payload/);
    expect(good!.status).toBe("ok");
    expect(JSON.stringify(rows.map((r) => r.payload))).not.toContain("topsecret");
  });

  it("exception while processing -> error row, still 200", async () => {
    const spy = vi.spyOn(await import("@/server/commerce/events"), "processInternalEvent").mockRejectedValueOnce(new Error("boom".repeat(300)));
    const body = JSON.parse(fx("refund"));
    body.data.id = "ord-boom";
    const raw = JSON.stringify(body);
    expect(await send(raw)).toEqual({ status: 200 });
    spy.mockRestore();
    const row = (await events()).find((r) => r.externalId.startsWith("refund:ord-boom"))!;
    expect(row.status).toBe("error");
    expect(row.error!.length).toBe(500);
    expect(row.error).toMatch(/^boomboom/);
  });

  it("row stuck in 'received' 2 min ago is processed on retry; 10 s ago is skipped", async () => {
    const mk = (id: string) => {
      const b = JSON.parse(fx("refund"));
      b.data.id = id;
      return JSON.stringify(b);
    };
    for (const [id, agoS, want] of [["stuck-old", 120, "ok"], ["stuck-new", 10, "received"]] as const) {
      const raw = mk(id);
      await t.db.insert(s.webhookEvents).values({
        gateway: "cakto", externalId: `refund:${id}:`, eventType: "refund", payload: JSON.parse(raw),
        status: "received", receivedAt: new Date(NOW - agoS * 1000),
      });
      expect(await send(raw)).toEqual({ status: 200 });
      const row = (await events()).find((r) => r.externalId === `refund:${id}:`)!;
      expect(row.status === "error" ? "ok" : row.status).toBe(want); // refund without purchase may end as error; any non-received = processed
    }
  });

  it("parallel identical deliveries -> 1 row, 1 entitlement", async () => {
    const raw = JSON.stringify({ ...JSON.parse(fx("purchase_approved")), data: { ...JSON.parse(fx("purchase_approved")).data, id: "ord-par", customer: { ...JSON.parse(fx("purchase_approved")).data.customer, email: "par@example.test" } } });
    const t0 = Math.floor(Date.now() / 1000);
    const h = () => new Headers({ "x-cakto-timestamp": String(t0), "x-cakto-signature": `v1=${createHmac("sha256", "test-cakto-secret").update(`${t0}.${raw}`).digest("hex")}` });
    const before = (await ents()).length;
    await Promise.all([handleWebhook("cakto", raw, h(), { after: () => {} }), handleWebhook("cakto", raw, h(), { after: () => {} })]);
    expect((await events()).filter((r) => r.externalId === "purchase_approved:ord-par:")).toHaveLength(1);
    expect((await ents()).length - before).toBe(1);
  });

  it("unauthenticated writes are bounded", async () => {
    const big = JSON.stringify({ event: "x".repeat(500), pad: "y".repeat(5000) });
    expect(await send(big, "wrong")).toEqual({ status: 401 });
    const row = (await events()).find((r) => r.eventType.startsWith("xxx"))!;
    expect(row.eventType).toHaveLength(100);
    expect((row.payload as { raw: string }).raw).toHaveLength(2000);
    const n = (await events()).length;
    expect(await send("z".repeat(1_000_001))).toEqual({ status: 413 });
    expect((await events()).length).toBe(n);
  });
});
