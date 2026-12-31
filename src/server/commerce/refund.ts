import "server-only";
import { and, eq, inArray, notInArray, type SQL } from "drizzle-orm";
import { entitlements, offerables, session, subscriptions, user } from "@/db/schema";
import { logger } from "@/lib/logger";
import { caktoCancelSubscription } from "@/server/gateways/cakto/api";
import type { InternalEvent, ProcessResult, Task, Tx } from "./events";

type Reversal = Extract<InternalEvent, { type: "refunded" | "chargeback" }>;

const revoked = (reason: string) => ({ status: "revoked", revokedAt: new Date(), revokeReason: reason });

/** Marks subscriptions refunded and schedules a gateway cancel for the ones still charging, so no renewal bills a refunded buyer. */
async function refundSubscriptions(tx: Tx, where: SQL | undefined, tasks: Task[]) {
  const live = await tx
    .select({ gateway: subscriptions.gateway, externalId: subscriptions.externalId })
    .from(subscriptions)
    .where(and(where, notInArray(subscriptions.status, ["canceled", "refunded"])));
  await tx.update(subscriptions).set({ status: "refunded" }).where(where);
  for (const { gateway, externalId } of live) {
    if (gateway !== "cakto") continue;
    tasks.push(async () => {
      const r = await caktoCancelSubscription(externalId);
      if (!r.ok) logger.error({ status: r.status }, "cakto cancel after refund failed");
    });
  }
}

async function findTransaction(tx: Tx, e: Reversal) {
  return tx
    .select({ userId: entitlements.userId, offerableId: offerables.id, kind: offerables.kind })
    .from(entitlements)
    .innerJoin(offerables, eq(offerables.id, entitlements.offerableId))
    .where(and(eq(entitlements.gateway, e.gateway), eq(entitlements.transactionRef, e.transactionRef)));
}

export async function handleRefund(tx: Tx, e: Reversal, tasks: Task[]): Promise<ProcessResult> {
  const rows = await findTransaction(tx, e);
  if (rows.length === 0) return { status: "error", error: `unknown_transaction:${e.transactionRef}` };
  const reason = `refund:${e.transactionRef}`;
  for (const { userId, offerableId, kind } of rows) {
    await tx
      .update(entitlements)
      .set(revoked(reason))
      .where(and(eq(entitlements.gateway, e.gateway), eq(entitlements.transactionRef, e.transactionRef), eq(entitlements.status, "active")));
    const refundedSubs = kind === "subscription" ? [offerableId] : [];
    if (kind === "main") {
      // Dependents of the main go too, whatever their transaction (a bump may arrive before its main).
      const deps = await tx.select({ id: offerables.id, kind: offerables.kind }).from(offerables).where(eq(offerables.dependsOnOfferableId, offerableId));
      if (deps.length > 0) {
        await tx
          .update(entitlements)
          .set(revoked(reason))
          .where(and(eq(entitlements.userId, userId), eq(entitlements.status, "active"), inArray(entitlements.offerableId, deps.map((d) => d.id))));
      }
      refundedSubs.push(...deps.filter((d) => d.kind === "subscription").map((d) => d.id));
    }
    if (refundedSubs.length > 0) {
      await refundSubscriptions(tx, and(eq(subscriptions.userId, userId), inArray(subscriptions.offerableId, refundedSubs)), tasks);
    }
  }
  return { status: "ok" };
}

export async function handleChargeback(tx: Tx, e: Reversal, tasks: Task[]): Promise<ProcessResult> {
  const [owner] = await findTransaction(tx, e);
  if (!owner) return { status: "error", error: `unknown_transaction:${e.transactionRef}` };
  const reason = `chargeback:${e.transactionRef}`;
  // The transaction owner is blocked; customerEmail may belong to someone else.
  const [row] = await tx
    .update(user)
    .set({ blockedAt: new Date(), blockedReason: reason })
    .where(eq(user.id, owner.userId))
    .returning({ id: user.id });
  if (!row) return { status: "error", error: "unknown_customer" };
  await tx.update(entitlements).set(revoked(reason)).where(and(eq(entitlements.userId, row.id), eq(entitlements.status, "active")));
  await refundSubscriptions(tx, and(eq(subscriptions.userId, row.id), notInArray(subscriptions.status, ["canceled", "refunded"])), tasks);
  // Access drops on the next request, not at session expiry.
  await tx.delete(session).where(eq(session.userId, row.id));
  return { status: "ok" };
}
