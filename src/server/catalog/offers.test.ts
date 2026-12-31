import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { createTestDb } from "@/test/db";
import { DEFAULT_THEME } from "@/theme/tokens";

vi.mock("server-only", () => ({}));
let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("@/db", () => ({ getDb: () => t.db }));
vi.mock("next/headers", () => ({ headers: () => { throw new Error("No browser context"); } }));
const { updateOfferable } = await import("@/server/catalog/offers");
const ctx = { admin: { user: { id: "catalog-admin" } } };
let productId: string;
let otherId: string;

beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(s.user).values({ id: ctx.admin.user.id, name: "Admin", email: "admin@example.test" });
  const rows = await t.db.insert(s.products).values([
    { slug: "one", name: "One", theme: DEFAULT_THEME },
    { slug: "two", name: "Two", theme: DEFAULT_THEME },
  ]).returning({ id: s.products.id });
  productId = rows[0]!.id;
  otherId = rows[1]!.id;
});
afterAll(() => t.close());

async function offer(product = productId, dependsOnOfferableId: string | null = null) {
  const [row] = await t.db.insert(s.offerables).values({
    productId: product, slug: randomUUID(), name: "Original", kind: "main", dependsOnOfferableId,
  }).returning();
  return row!;
}

const input = (offerableId: string, dependsOnOfferableId: string | null = null) => ({
  offerableId, name: "Renamed", kind: "subscription" as "main" | "subscription", dependsOnOfferableId, grantsMonthly: true,
});
const update = (data: ReturnType<typeof input>) => updateOfferable.execute(updateOfferable.schema.parse(data), ctx);

describe("updateOfferable", () => {
  it("updates settings without browser cookies, preserves slug and audits the actor", async () => {
    const row = await offer();
    expect(await update(input(row.id))).toEqual({ ok: true });
    expect(await t.db.select().from(s.offerables).where(eq(s.offerables.id, row.id))).toMatchObject([
      { slug: row.slug, name: "Renamed", kind: "subscription", grantsMonthly: true },
    ]);
    expect(await t.db.select().from(s.auditLog).where(eq(s.auditLog.action, "update_offerable")))
      .toMatchObject([{ actorId: ctx.admin.user.id, details: { offerableId: row.id } }]);
  });

  it("rejects wrong-product dependencies, self links and indirect cycles without writes", async () => {
    const a = await offer();
    const b = await offer(productId, a.id);
    const c = await offer(productId, b.id);
    const outsider = await offer(otherId);
    for (const dependency of [a.id, c.id, outsider.id]) {
      expect(await update(input(a.id, dependency))).toEqual({ error: "admin.invalidInput" });
    }
    expect(await t.db.select().from(s.offerables).where(eq(s.offerables.id, a.id))).toEqual([a]);
  });

  it("allows an acyclic dependency within the product", async () => {
    const a = await offer();
    const b = await offer();
    expect(await update(input(b.id, a.id))).toEqual({ ok: true });
  });

  it("preserves purchased access rules while allowing a rename", async () => {
    const row = await offer();
    await t.db.insert(s.entitlements).values({ userId: ctx.admin.user.id, offerableId: row.id, source: "webhook", gateway: "manual", transactionRef: "history" });
    expect(await update(input(row.id))).toEqual({ error: "offers.inUse" });
    expect(await update({ ...input(row.id), kind: "main", grantsMonthly: false })).toEqual({ ok: true });
    expect(await t.db.select().from(s.entitlements).where(eq(s.entitlements.offerableId, row.id))).toHaveLength(1);
  });

  it("rejects one side of concurrent edits that would form a cycle", async () => {
    const a = await offer();
    const b = await offer();
    const results = await Promise.all([update(input(a.id, b.id)), update(input(b.id, a.id))]);
    expect(results.filter((r) => "ok" in r)).toHaveLength(1);
    expect(results).toContainEqual({ error: "admin.invalidInput" });
  });

  it("preserves subscription rules even without entitlement rows", async () => {
    const row = await offer();
    await t.db.insert(s.subscriptions).values({
      userId: ctx.admin.user.id, offerableId: row.id, gateway: "cakto", externalId: randomUUID(),
      status: "active", amountCents: 1000, currency: "BRL", startedAt: new Date(),
    });
    expect(await update(input(row.id))).toEqual({ error: "offers.inUse" });
  });

  it("refuses a missing offerable", async () => {
    expect(await update(input(randomUUID()))).toEqual({ error: "admin.invalidInput" });
  });
});
