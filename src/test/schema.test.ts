import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as s from "@/db/schema";
import { DEFAULT_THEME } from "@/theme/tokens";
import { createTestDb } from "./db";

let t: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());

// Drizzle wraps driver errors; the Postgres message is in the cause chain.
async function rejectsWith(p: Promise<unknown>, re: RegExp) {
  const e = await p.then(() => null, (x: unknown) => x as Error & { cause?: Error });
  expect(e, "expected insert to fail").not.toBeNull();
  expect(`${e!.message} ${e!.cause?.message ?? ""}`).toMatch(re);
}

const event = { gateway: "cakto", externalId: "evt-1", eventType: "purchase_approved", payload: {} };

describe("schema constraints", () => {
  it("rejects duplicate webhook_events (gateway, externalId)", async () => {
    await t.db.insert(s.webhookEvents).values(event);
    await rejectsWith(t.db.insert(s.webhookEvents).values(event), /webhook_events_gateway_external_unique/);
  });

  it("rejects duplicate gateway_offers (gateway, externalOfferId)", async () => {
    const [p] = await t.db.insert(s.products).values({ slug: "p", name: "P", theme: DEFAULT_THEME }).returning();
    const [o] = await t.db.insert(s.offerables).values({ productId: p!.id, slug: "main", name: "Main", kind: "main" }).returning();
    const row = { gateway: "cakto", externalOfferId: "demo001", offerableId: o!.id, locale: "pt-BR", checkoutUrl: "https://x" };
    await t.db.insert(s.gatewayOffers).values(row);
    await rejectsWith(t.db.insert(s.gatewayOffers).values(row), /gateway_offers_gateway_external_unique/);
  });

  it("requires exactly one of offerableId / moduleId on entitlements", async () => {
    await t.db.insert(s.user).values({ id: "u1", name: "U", email: "u1@x.com" });
    const base = { userId: "u1", source: "admin" };
    await rejectsWith(t.db.insert(s.entitlements).values(base), /entitlements_target_check/);
    const [o] = await t.db.select().from(s.offerables).limit(1);
    const [m] = await t.db
      .insert(s.modules)
      .values({ productId: o!.productId, slug: "m", position: 1, title: { "pt-BR": "M" }, description: {}, kind: "standard" })
      .returning();
    await rejectsWith(
      t.db.insert(s.entitlements).values({ ...base, offerableId: o!.id, moduleId: m!.id }),
      /entitlements_target_check/,
    );
    await t.db.insert(s.entitlements).values({ ...base, moduleId: m!.id });
  });

  it("limits progress.score to 0..10", async () => {
    const [m] = await t.db.select().from(s.modules).limit(1);
    const [item] = await t.db
      .insert(s.contentItems)
      .values({ moduleId: m!.id, position: 1, type: "pdf", title: { "pt-BR": "I" } })
      .returning();
    await rejectsWith(t.db.insert(s.progress).values({ userId: "u1", itemId: item!.id, score: 11 }), /progress_score_check/);
    await t.db.insert(s.progress).values({ userId: "u1", itemId: item!.id, score: 10 });
  });

  it("applies user defaults", async () => {
    const r = await t.db.execute(sql`select role, locale from "user" where id = 'u1'`);
    expect(r.rows).toEqual([{ role: "member", locale: "pt-BR" }]);
  });
});
