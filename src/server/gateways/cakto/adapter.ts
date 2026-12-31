import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { getCaktoWebhookSecret } from "@/lib/env";
import { logger } from "@/lib/logger";
import type { InternalEvent } from "@/server/commerce";
import type { GatewayAdapter, TranslatedEvent } from "../types";
import { abandonmentSchema, envelopeSchema, orderSchema, type CaktoOrder } from "./schema";

const TOLERANCE_SECONDS = 300;
const SUB_EVENT = {
  subscription_renewed: "subscription_renewed",
  subscription_late_recovered: "subscription_renewed",
  subscription_resumed: "subscription_renewed",
  subscription_renewal_refused: "subscription_past_due",
  subscription_late: "subscription_past_due",
  subscription_paused: "subscription_past_due",
  subscription_canceled: "subscription_canceled",
} as const;

function verify({ rawBody, headers }: { rawBody: string; headers: Headers }, now = Date.now()): boolean {
  const ts = headers.get("x-cakto-timestamp")?.trim();
  const sigHeader = headers.get("x-cakto-signature");
  if (!ts || !sigHeader || !/^\d{1,15}$/.test(ts)) return false;
  if (Math.abs(now / 1000 - Number(ts)) > TOLERANCE_SECONDS) return false;
  let secret: string;
  try {
    secret = getCaktoWebhookSecret();
  } catch {
    logger.error("cakto webhook secret not configured");
    return false;
  }
  const expected = Buffer.from(createHmac("sha256", secret).update(`${ts}.${rawBody}`).digest("hex"));
  return sigHeader.split(",").some((part) => {
    const p = part.trim();
    if (!p.startsWith("v1=")) return false;
    const got = Buffer.from(p.slice(3).toLowerCase());
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

const hash = (raw: string) => createHash("sha256").update(raw).digest("hex").slice(0, 16);

function mapOrder(event: string, o: CaktoOrder, receivedAt: Date): InternalEvent | string {
  const base = { gateway: "cakto" };
  if (event === "purchase_approved") {
    const amount = o.amount ?? o.baseAmount;
    if (!o.offer || !o.paidAt || amount == null) return "missing offer, paidAt or amount";
    return {
      ...base, type: "purchase_approved", transactionRef: o.id, externalOfferId: o.offer.id,
      customer: { email: o.customer.email, name: o.customer.name ?? "" },
      amountCents: Math.round(amount * 100), currency: o.currency, paidAt: o.paidAt,
      ...(o.subscription && { subscription: { externalId: o.subscription.id, nextChargeAt: o.subscription.next_payment_date ?? null } }),
    };
  }
  if (event === "refund" || event === "chargeback") {
    if (!o.offer) return "missing offer";
    return {
      ...base, type: event === "refund" ? "refunded" : "chargeback", transactionRef: o.id,
      externalOfferId: o.offer.id, customerEmail: o.customer.email,
    };
  }
  if (!o.subscription) return "missing subscription";
  const type = SUB_EVENT[event as keyof typeof SUB_EVENT];
  return {
    ...base, type, subscriptionExternalId: o.subscription.id,
    // The order's createdAt is the original purchase, not when the charge failed: past_due starts at receipt.
    at: type === "subscription_past_due" ? receivedAt : (o.canceledAt ?? o.createdAt),
    nextChargeAt: o.subscription.next_payment_date ?? null,
  };
}

function translateOne(event: string, data: unknown, raw: string, i: number, receivedAt: Date): TranslatedEvent {
  if (event === "checkout_abandonment") {
    const a = abandonmentSchema.safeParse(data);
    const externalId = a.success
      ? `checkout_abandonment:${a.data.customerEmail}:${a.data.offer.id}:${a.data.createdAt}`
      : `checkout_abandonment:${hash(raw)}:${i}`;
    return { externalId, eventType: event, event: null };
  }
  const mapped = event === "purchase_approved" || event === "refund" || event === "chargeback" || Object.hasOwn(SUB_EVENT, event);
  const o = orderSchema.safeParse(data);
  if (!o.success) {
    const id = (data as { id?: unknown } | null)?.id;
    const externalId = typeof id === "string" && id ? `${event}:${id}:` : `${event}:${hash(raw)}:${i}`;
    return mapped
      ? { externalId, eventType: event, event: null, error: `invalid_payload:${o.error.issues[0]?.path.join(".") ?? ""}` }
      : { externalId, eventType: event, event: null };
  }
  const externalId = `${event}:${o.data.id}:${o.data.subscription_period ?? ""}`;
  if (!mapped) return { externalId, eventType: event, event: null };
  const r = mapOrder(event, o.data, receivedAt);
  return typeof r === "string"
    ? { externalId, eventType: event, event: null, error: `invalid_payload:${r}` }
    : { externalId, eventType: event, event: r };
}

function translate(rawBody: string, receivedAt = new Date()): TranslatedEvent[] {
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return [{ externalId: `invalid:${hash(rawBody)}`, eventType: "unknown", event: null, error: "invalid_json" }];
  }
  const env = envelopeSchema.safeParse(json);
  if (!env.success) return [{ externalId: `invalid:${hash(rawBody)}`, eventType: "unknown", event: null, error: "invalid_envelope" }];
  const { event, data } = env.data;
  const items = Array.isArray(data) ? data : [data];
  return items.map((d, i) => translateOne(event, d, rawBody, i, receivedAt));
}

export const caktoAdapter: GatewayAdapter = { name: "cakto", verify, translate };
