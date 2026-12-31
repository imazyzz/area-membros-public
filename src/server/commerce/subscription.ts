import "server-only";
import { eq } from "drizzle-orm";
import { subscriptions } from "@/db/schema";
import type { InternalEvent, ProcessResult, Tx } from "./events";

type SubEvent = Extract<InternalEvent, { subscriptionExternalId: string }>;

export async function handleSubscriptionEvent(tx: Tx, e: SubEvent): Promise<ProcessResult> {
  const [sub] = await tx.select().from(subscriptions).where(eq(subscriptions.externalId, e.subscriptionExternalId));
  if (!sub) return { status: "error", error: `unknown_subscription:${e.subscriptionExternalId}` };
  // A refunded subscription is final (refund/chargeback); late gateway events do not reopen it.
  // A charge attempt on it means the gateway still bills the buyer: surface it in the admin log.
  if (sub.status === "refunded") {
    return e.type === "subscription_canceled" ? { status: "ok" } : { status: "error", error: "subscription_refunded" };
  }
  // A late past_due must not cut the paid period of a canceled subscription.
  if (e.type === "subscription_past_due" && sub.status === "canceled") return { status: "ok" };
  const set =
    e.type === "subscription_renewed"
      ? { status: "active", pastDueAt: null, canceledAt: null, accessUntil: null, nextChargeAt: e.nextChargeAt ?? sub.nextChargeAt }
      : e.type === "subscription_past_due"
        ? { status: "past_due", pastDueAt: sub.pastDueAt ?? e.at }
        : { status: "canceled", canceledAt: e.at, accessUntil: e.nextChargeAt ?? sub.nextChargeAt ?? e.at };
  await tx.update(subscriptions).set(set).where(eq(subscriptions.id, sub.id));
  return { status: "ok" };
}
