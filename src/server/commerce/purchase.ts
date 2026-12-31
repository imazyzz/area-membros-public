import "server-only";
import { and, eq, ne } from "drizzle-orm";
import { entitlements, gatewayOffers, offerables, products, subscriptions, user } from "@/db/schema";
import { newUserRow, normalizeEmail, purchaseEmail } from "./email";
import type { InternalEvent, ProcessResult, Task, Tx } from "./events";

type Purchase = Extract<InternalEvent, { type: "purchase_approved" }>;

export async function handlePurchase(tx: Tx, e: Purchase, tasks: Task[]): Promise<ProcessResult> {
  const [offer] = await tx
    .select({ offerableId: gatewayOffers.offerableId, locale: gatewayOffers.locale, product: products })
    .from(gatewayOffers)
    .innerJoin(offerables, eq(offerables.id, gatewayOffers.offerableId))
    .innerJoin(products, eq(products.id, offerables.productId))
    .where(and(eq(gatewayOffers.gateway, e.gateway), eq(gatewayOffers.externalOfferId, e.externalOfferId)));
  if (!offer) return { status: "error", error: `unknown_offer:${e.gateway}:${e.externalOfferId}` };

  const email = normalizeEmail(e.customer.email);
  const [created] = await tx
    .insert(user)
    .values(newUserRow({ email, name: e.customer.name, locale: offer.locale }))
    .onConflictDoNothing({ target: user.email })
    .returning({ id: user.id });
  const userId = created?.id ?? (await tx.select({ id: user.id }).from(user).where(eq(user.email, email)))[0]!.id;

  const [granted] = await tx
    .insert(entitlements)
    .values({
      userId, offerableId: offer.offerableId, source: "webhook", startedAt: e.paidAt,
      gateway: e.gateway, transactionRef: e.transactionRef,
    })
    .onConflictDoNothing()
    .returning({ id: entitlements.id });

  // Replays (no new entitlement) never touch the subscription; a refunded one is final.
  if (granted && e.subscription) {
    const values = { status: "active", amountCents: e.amountCents, currency: e.currency, nextChargeAt: e.subscription.nextChargeAt };
    await tx
      .insert(subscriptions)
      .values({ userId, offerableId: offer.offerableId, gateway: e.gateway, externalId: e.subscription.externalId, startedAt: e.paidAt, ...values })
      .onConflictDoUpdate({ target: subscriptions.externalId, set: values, setWhere: ne(subscriptions.status, "refunded") });
  }

  // A replayed event inserts nothing and sends nothing.
  if (granted) tasks.push(purchaseEmail(created ? "welcome" : "new_content", userId, offer.product));
  return { status: "ok" };
}
