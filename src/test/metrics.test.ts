import { describe, expect, it } from "vitest";
import { type SubRow, subscriptionMetrics } from "@/server/admin/metrics";

const now = new Date("2026-11-15T12:00:00Z");
const sub = (o: Partial<SubRow> = {}): SubRow => ({
  status: "active", amountCents: 1990, currency: "BRL", startedAt: new Date("2026-01-01T00:00:00Z"), canceledAt: null, ...o,
});

describe("subscriptionMetrics", () => {
  it("MRR sums only active, per currency", () => {
    const m = subscriptionMetrics([sub(), sub(), sub({ amountCents: 900, currency: "USD" }), sub({ status: "past_due" })], now);
    expect(m.mrr).toEqual({ BRL: 3980, USD: 900 });
    expect(m.active).toBe(3);
  });
  it("churn = canceled this month / active at month start", () => {
    const active = Array.from({ length: 8 }, () => sub());
    const canceled = [1, 2].map((d) => sub({ status: "canceled", canceledAt: new Date(`2026-11-0${d}T10:00:00Z`) }));
    const m = subscriptionMetrics([...active, ...canceled], now);
    expect(m.canceledThisMonth).toBe(2);
    expect(m.churnMonth).toBe(0.2);
  });
  it("is 0 with no subscriptions", () => {
    expect(subscriptionMetrics([], now)).toEqual({ mrr: {}, active: 0, canceledThisMonth: 0, churnMonth: 0 });
  });
  it("month boundary is UTC: cancel 1 ms before month start is not counted", () => {
    const before = sub({ status: "canceled", canceledAt: new Date("2026-10-31T23:59:59.999Z") });
    const at = sub({ status: "canceled", canceledAt: new Date("2026-11-01T00:00:00.000Z") });
    expect(subscriptionMetrics([before], now).canceledThisMonth).toBe(0);
    const m = subscriptionMetrics([before, at], now);
    expect(m.canceledThisMonth).toBe(1);
    expect(m.churnMonth).toBe(1); // only `at` was active at month start; `before` canceled earlier
  });
  it("refunded excluded from the denominator", () => {
    const m = subscriptionMetrics([sub(), sub({ status: "refunded", canceledAt: null })], now);
    expect(m.churnMonth).toBe(0);
    expect(subscriptionMetrics([sub({ status: "refunded" })], now).churnMonth).toBe(0);
  });
  it("churn numerator: started and canceled in the same month, or refunded, is not churn", () => {
    const sameMonth = sub({ status: "canceled", startedAt: new Date("2026-11-02T00:00:00Z"), canceledAt: new Date("2026-11-05T00:00:00Z") });
    const refunded = sub({ status: "refunded", canceledAt: new Date("2026-11-03T00:00:00Z") });
    const m = subscriptionMetrics([sub(), sameMonth, refunded], now);
    expect(m.canceledThisMonth).toBe(2);
    expect(m.churnMonth).toBe(0);
  });
});
