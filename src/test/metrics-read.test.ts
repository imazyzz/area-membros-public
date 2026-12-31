import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { seedCommerce } from "./commerce-fixtures";
import { createTestDb } from "./db";

let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ getDb: () => t.db }));
const { getSubscriptionDashboard, listSubscriptions } = await import("@/server/admin/metrics-read");

const now = new Date("2026-11-15T12:00:00Z");
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.close(); });

describe("subscription reads", () => {
  it("dashboard + paginated list newest first with filter", async () => {
    const { sub } = await seedCommerce(t.db);
    await t.db.insert(s.user).values({ id: "u", name: "U", email: "u@x.test" });
    const rows = Array.from({ length: 27 }, (_, i) => ({
      userId: "u", offerableId: sub, gateway: "cakto", externalId: `e${i}`, status: i === 0 ? "canceled" : "active",
      amountCents: 1000, currency: "BRL", startedAt: new Date(Date.UTC(2026, 0, 1 + i)), canceledAt: i === 0 ? new Date("2026-11-02T00:00:00Z") : null,
    }));
    await t.db.insert(s.subscriptions).values(rows);
    const d = await getSubscriptionDashboard(now);
    expect(d).toMatchObject({ mrr: { BRL: 26000 }, active: 26, canceledThisMonth: 1 });
    const p1 = await listSubscriptions({ page: 1 });
    expect(p1.total).toBe(27);
    expect(p1.items).toHaveLength(25);
    expect(p1.items[0]?.email).toBe("u@x.test");
    expect(p1.items[0]?.startedAt.getTime()).toBeGreaterThan(p1.items[24]!.startedAt.getTime());
    expect(await listSubscriptions({ page: 2 }).then((r) => r.items.length)).toBe(2);
    expect((await listSubscriptions({ page: 1, status: "canceled" })).total).toBe(1);
  });
});
