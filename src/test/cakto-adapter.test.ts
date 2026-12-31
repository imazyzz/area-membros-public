import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.stubEnv("CAKTO_WEBHOOK_SECRET", "test-cakto-secret");

const { getAdapter } = await import("@/server/gateways");
const adapter = getAdapter("cakto")!;
const fx = (n: string) => readFileSync(`src/test/fixtures/cakto/${n}.json`, "utf8");
const NOW = 1_800_000_000_000;
const sign = (ts: number | string, raw: string, secret = "test-cakto-secret") =>
  `v1=${createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex")}`;
const req = (rawBody: string, h: Record<string, string>) => ({ rawBody, headers: new Headers(h) });
const ts = NOW / 1000;
const signed = (raw: string, t = ts) => req(raw, { "x-cakto-timestamp": String(t), "x-cakto-signature": sign(t, raw) });

describe("registry", () => {
  it("returns cakto adapter, null otherwise", () => {
    expect(adapter.name).toBe("cakto");
    expect(getAdapter("stripe")).toBeNull();
  });
});

describe("verify", () => {
  const raw = fx("purchase_approved");
  it("accepts valid signature", () => expect(adapter.verify(signed(raw), NOW)).toBe(true));
  it("accepts any v1 entry among several", () => {
    const h = `v2=abc, v1=${"0".repeat(64)}, ${sign(ts, raw)}`;
    expect(adapter.verify(req(raw, { "x-cakto-timestamp": String(ts), "x-cakto-signature": h }), NOW)).toBe(true);
  });
  it("rejects wrong signature, wrong secret, missing headers", () => {
    expect(adapter.verify(req(raw, { "x-cakto-timestamp": String(ts), "x-cakto-signature": sign(ts, raw, "other") }), NOW)).toBe(false);
    expect(adapter.verify(req(raw, {}), NOW)).toBe(false);
    expect(adapter.verify(req(raw, { "x-cakto-timestamp": String(ts) }), NOW)).toBe(false);
    expect(adapter.verify(req(raw, { "x-cakto-signature": sign(ts, raw) }), NOW)).toBe(false);
  });
  it("rejects timestamp 301 s old, accepts 300 s", () => {
    expect(adapter.verify(signed(raw, ts - 301), NOW)).toBe(false);
    expect(adapter.verify(signed(raw, ts - 300), NOW)).toBe(true);
    expect(adapter.verify(signed(raw, ts + 301), NOW)).toBe(false);
  });
  it("rejects body altered by 1 byte", () => {
    const r = signed(raw);
    expect(adapter.verify({ ...r, rawBody: raw.replace("37", "38") }, NOW)).toBe(false);
  });
  it("accepts uppercase hex signature", () => {
    const sig = `v1=${sign(ts, raw).slice(3).toUpperCase()}`;
    expect(adapter.verify(req(raw, { "x-cakto-timestamp": String(ts), "x-cakto-signature": sig }), NOW)).toBe(true);
  });
  it("rejects timestamps 1e3 and -5", () => {
    for (const t of ["1e3", "-5"])
      expect(adapter.verify(req(raw, { "x-cakto-timestamp": t, "x-cakto-signature": sign(t, raw) }), NOW)).toBe(false);
  });
  it("rejects empty secret", async () => {
    vi.stubEnv("CAKTO_WEBHOOK_SECRET", "");
    try {
      expect(adapter.verify(req(raw, { "x-cakto-timestamp": String(ts), "x-cakto-signature": sign(ts, raw, "") }), NOW)).toBe(false);
    } finally {
      vi.stubEnv("CAKTO_WEBHOOK_SECRET", "test-cakto-secret");
    }
  });
  it("does not throw on garbled or different-length signatures", () => {
    for (const sig of ["v1=abc", "v1=", "v1", "garbage", "v1=zz,,", "v1=" + "a".repeat(500)])
      expect(adapter.verify(req(raw, { "x-cakto-timestamp": String(ts), "x-cakto-signature": sig }), NOW)).toBe(false);
    expect(adapter.verify(req(raw, { "x-cakto-timestamp": "abc", "x-cakto-signature": sign(ts, raw) }), NOW)).toBe(false);
  });
});

describe("translate", () => {
  const one = (n: string) => {
    const r = adapter.translate(fx(n));
    expect(r).toHaveLength(1);
    return r[0]!;
  };
  it("purchase_approved (37 BRL, one-time)", () => {
    const r = one("purchase_approved");
    expect(r).toMatchObject({ externalId: "purchase_approved:ord-1:", eventType: "purchase_approved" });
    expect(r.event).toEqual({
      type: "purchase_approved", gateway: "cakto", transactionRef: "ord-1", externalOfferId: "demo001",
      customer: { email: "Maria@Example.test ", name: "Maria Souza" }, amountCents: 3700, currency: "BRL",
      paidAt: new Date("2026-11-01T12:01:00.000Z"),
    });
  });
  it("purchase_approved with subscription", () => {
    const r = one("purchase_approved_subscription");
    expect(r.externalId).toBe("purchase_approved:ord-3:1");
    expect(r.event).toMatchObject({ amountCents: 4700, subscription: { externalId: "sub-1", nextChargeAt: new Date("2026-12-01T12:00:00.000Z") } });
  });
  it("V2 array yields one item per element; 19.9 -> 1990", () => {
    const r = adapter.translate(fx("purchase_approved_v2_array"));
    expect(r.map((i) => i.externalId)).toEqual(["purchase_approved:ord-1:", "purchase_approved:ord-2:"]);
    expect(r[1]!.event).toMatchObject({ transactionRef: "ord-2", externalOfferId: "demo002", amountCents: 1990 });
  });
  it("refund and chargeback (MED)", () => {
    expect(one("refund").event).toEqual({ type: "refunded", gateway: "cakto", transactionRef: "ord-1", externalOfferId: "demo001", customerEmail: "Maria@Example.test " });
    expect(one("chargeback").event).toMatchObject({ type: "chargeback", transactionRef: "ord-1" });
  });
  it("subscription events", () => {
    expect(one("subscription_canceled").event).toEqual({
      type: "subscription_canceled", gateway: "cakto", subscriptionExternalId: "sub-1",
      at: new Date("2026-11-20T09:00:00.000Z"), nextChargeAt: new Date("2026-12-01T12:00:00.000Z"),
    });
    const received = new Date("2026-12-03T08:00:00.000Z");
    // past_due is dated at receipt, not by the order's createdAt (the original purchase).
    expect(adapter.translate(fx("subscription_late"), received)[0]!.event).toMatchObject({ type: "subscription_past_due", at: received });
    expect(one("subscription_renewed").event).toMatchObject({ type: "subscription_renewed", nextChargeAt: new Date("2027-01-01T12:00:00.000Z") });
  });
  it("amount null falls back to baseAmount", () => {
    const body = JSON.parse(fx("purchase_approved"));
    body.data.amount = null;
    body.data.baseAmount = 19.9;
    expect(adapter.translate(JSON.stringify(body))[0]!.event).toMatchObject({ amountCents: 1990 });
  });
  it("unmapped events are ignored without error", () => {
    expect(one("pix_gerado")).toEqual({ externalId: "pix_gerado:ord-1:", eventType: "pix_gerado", event: null });
    const c = one("checkout_abandonment");
    expect(c).toMatchObject({ externalId: "checkout_abandonment:joao@example.test:demo001:2026-11-02T08:00:00.000Z", event: null });
    expect(c.error).toBeUndefined();
  });
  it("invalid payload for a mapped event yields error item", () => {
    const body = JSON.parse(fx("purchase_approved"));
    delete body.data.offer;
    const r = adapter.translate(JSON.stringify(body));
    expect(r[0]).toMatchObject({ eventType: "purchase_approved", event: null });
    expect(r[0]!.error).toBeTruthy();
    const sub = JSON.parse(fx("subscription_canceled"));
    sub.data.subscription = null;
    expect(adapter.translate(JSON.stringify(sub))[0]!.error).toBeTruthy();
  });
  it("unparseable V2 elements get index-distinct externalIds", () => {
    const r = adapter.translate(JSON.stringify({ event: "purchase_approved", data: [{}, {}] }));
    expect(new Set(r.map((i) => i.externalId)).size).toBe(2);
    expect(r.every((i) => i.error)).toBe(true);
  });
  it("inherited property names are not subscription events", () => {
    const r = adapter.translate(JSON.stringify({ event: "toString", data: JSON.parse(fx("purchase_approved")).data }));
    expect(r[0]).toMatchObject({ event: null });
    expect(r[0]!.error).toBeUndefined();
  });
  it("garbled JSON yields one error item", () => {
    const r = adapter.translate("{nope");
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ event: null, error: "invalid_json" });
  });
});
