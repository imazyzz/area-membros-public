import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { createTestDb } from "./db";
import { nextEmail, PAID_AT, purchase, seedCommerce } from "./commerce-fixtures";

let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({}) }));
vi.mock("@/db", () => ({ getDb: () => t.db }));
vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-with-at-least-32-characters!");
vi.stubEnv("BETTER_AUTH_URL", "https://membros.example.test");
vi.stubEnv("EMAIL_FROM", "Fallback <fallback@example.test>");

const { processInternalEvent, grantByAdmin, revokeEntitlement } = await import("@/server/commerce");

let cat: Awaited<ReturnType<typeof seedCommerce>>;
const after = () => {};
const d = (x: string) => new Date(x);
let k = 0;

async function newSub(nextChargeAt: Date | null = d("2026-12-01T00:00:00Z")) {
  const externalId = `sub-${++k}`;
  await processInternalEvent(purchase({ email: nextEmail(), externalOfferId: "o-sub", subscription: { externalId, nextChargeAt } }), { after });
  return externalId;
}
const subOf = async (externalId: string) =>
  (await t.db.select().from(s.subscriptions).where(eq(s.subscriptions.externalId, externalId)))[0]!;
const ev = (type: "subscription_renewed" | "subscription_past_due" | "subscription_canceled", subscriptionExternalId: string, at: string, next: string | null = null) =>
  processInternalEvent({ type, gateway: "cakto", subscriptionExternalId, at: d(at), nextChargeAt: next ? d(next) : null }, { after });

beforeAll(async () => {
  t = await createTestDb();
  cat = await seedCommerce(t.db);
});
afterAll(() => t.close());

describe("subscription events", () => {
  it("past_due sets pastDueAt once; renewed reactivates, clears pastDueAt, updates nextChargeAt", async () => {
    const id = await newSub();
    expect(await ev("subscription_past_due", id, "2026-12-02T00:00:00Z")).toEqual({ status: "ok" });
    expect(await subOf(id)).toMatchObject({ status: "past_due", pastDueAt: d("2026-12-02T00:00:00Z") });
    await ev("subscription_past_due", id, "2026-12-05T00:00:00Z");
    expect((await subOf(id)).pastDueAt).toEqual(d("2026-12-02T00:00:00Z"));
    await ev("subscription_renewed", id, "2026-12-06T00:00:00Z", "2027-01-06T00:00:00Z");
    expect(await subOf(id)).toMatchObject({ status: "active", pastDueAt: null, nextChargeAt: d("2027-01-06T00:00:00Z") });
  });

  it("canceled: canceledAt = at, accessUntil = event nextChargeAt", async () => {
    const id = await newSub();
    await ev("subscription_canceled", id, "2026-11-10T00:00:00Z", "2026-11-30T00:00:00Z");
    expect(await subOf(id)).toMatchObject({
      status: "canceled", canceledAt: d("2026-11-10T00:00:00Z"), accessUntil: d("2026-11-30T00:00:00Z"),
    });
  });

  it("canceled without nextChargeAt falls back to the stored one, then to at", async () => {
    const stored = await newSub(d("2026-12-01T00:00:00Z"));
    await ev("subscription_canceled", stored, "2026-11-10T00:00:00Z");
    expect((await subOf(stored)).accessUntil).toEqual(d("2026-12-01T00:00:00Z"));
    const none = await newSub(null);
    await ev("subscription_canceled", none, "2026-11-10T00:00:00Z");
    expect((await subOf(none)).accessUntil).toEqual(d("2026-11-10T00:00:00Z"));
  });

  it("past_due after cancel is ignored; renewed clears the cancel dates", async () => {
    const id = await newSub();
    await ev("subscription_canceled", id, "2026-11-10T00:00:00Z", "2026-11-30T00:00:00Z");
    await ev("subscription_past_due", id, "2026-11-30T00:00:00Z");
    expect(await subOf(id)).toMatchObject({ status: "canceled", pastDueAt: null, accessUntil: d("2026-11-30T00:00:00Z") });
    await ev("subscription_renewed", id, "2026-12-01T00:00:00Z", "2027-01-01T00:00:00Z");
    expect(await subOf(id)).toMatchObject({ status: "active", canceledAt: null, accessUntil: null });
  });

  it("unknown subscription is an error", async () => {
    expect(await ev("subscription_renewed", "nope", "2026-11-10T00:00:00Z")).toEqual({
      status: "error", error: "unknown_subscription:nope",
    });
  });
});

describe("admin commands", () => {
  async function member() {
    const email = nextEmail();
    await processInternalEvent(purchase({ email, externalOfferId: "o-solo" }), { after });
    return (await t.db.select().from(s.user).where(eq(s.user.email, email)))[0]!.id;
  }
  const adminEnts = (userId: string) =>
    t.db.select().from(s.entitlements).where(and(eq(s.entitlements.userId, userId), eq(s.entitlements.source, "admin")));
  const audit = (userId: string) => t.db.select().from(s.auditLog).where(eq(s.auditLog.targetUserId, userId));

  it("grantByAdmin creates admin entitlements with startedAt and writes audit_log", async () => {
    const uid = await member();
    await grantByAdmin({ actorId: "adm", userId: uid, offerableIds: [cat.mainId], moduleIds: [cat.moduleId], startedAt: PAID_AT });
    const rows = await adminEnts(uid);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.status === "active" && r.startedAt.getTime() === PAID_AT.getTime())).toBe(true);
    const logs = await audit(uid);
    expect(logs).toHaveLength(2);
    expect(logs[0]).toMatchObject({ actorId: "adm", action: "grant" });
    expect(logs.map((l) => l.details)).toEqual(
      expect.arrayContaining([expect.objectContaining({ offerableId: cat.mainId }), expect.objectContaining({ moduleId: cat.moduleId })]),
    );
  });

  it("grantByAdmin skips targets that already have an active entitlement", async () => {
    const uid = await member();
    await grantByAdmin({ actorId: "adm", userId: uid, offerableIds: [cat.solo, cat.bump], moduleIds: [cat.moduleId] });
    await grantByAdmin({ actorId: "adm", userId: uid, offerableIds: [cat.bump], moduleIds: [cat.moduleId] });
    expect((await adminEnts(uid)).map((r) => r.offerableId ?? r.moduleId).sort()).toEqual([cat.bump, cat.moduleId].sort());
    expect(await audit(uid)).toHaveLength(2);
  });

  it("revokeEntitlement revokes with reason and writes audit_log", async () => {
    const uid = await member();
    const [ent] = await t.db.select().from(s.entitlements).where(eq(s.entitlements.userId, uid));
    await revokeEntitlement({ actorId: "adm", entitlementId: ent!.id, reason: "suporte" });
    const [row] = await t.db.select().from(s.entitlements).where(eq(s.entitlements.id, ent!.id));
    expect(row).toMatchObject({ status: "revoked", revokeReason: "suporte" });
    expect(row?.revokedAt).toBeInstanceOf(Date);
    expect(await audit(uid)).toEqual([
      expect.objectContaining({ actorId: "adm", action: "revoke", details: expect.objectContaining({ entitlementId: ent!.id, reason: "suporte" }) }),
    ]);
  });
});
