"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { subscriptions } from "@/db/schema";
import type { MessageKey } from "@/i18n";
import { logger } from "@/lib/logger";
import { caktoCancelSubscription } from "./gateways/cakto/api";
import { processInternalEvent } from "./commerce";
import { requireMember } from "./session";

type Result = { accessUntil: Date } | { error: MessageKey };

/** Cancels at Cakto, then records it locally; the later webhook has the same effect (same accessUntil). */
export async function cancelMySubscription(subscriptionId: string): Promise<Result> {
  const id = z.uuid().safeParse(subscriptionId);
  if (!id.success) return { error: "cancel.notAllowed" };
  const { user } = await requireMember();
  const db = getDb();
  const find = async () =>
    (await db.select().from(subscriptions).where(and(eq(subscriptions.id, id.data), eq(subscriptions.userId, user.id))))[0];
  const sub = await find();
  if (!sub || sub.gateway !== "cakto" || (sub.status !== "active" && sub.status !== "past_due")) return { error: "cancel.notAllowed" };

  const res = await caktoCancelSubscription(sub.externalId);
  if (!res.ok) {
    // 400 = Cakto says it is already canceled; accept only if our own record agrees (e.g. the webhook won the race).
    const gone = res.status === 404 || (res.status === 400 && res.detail);
    const now = res.status === 400 && res.detail ? await find() : undefined;
    if (now?.status !== "canceled") return { error: gone ? "cancel.contactSupport" : "cancel.failed" };
  } else {
    try {
      await processInternalEvent({
        type: "subscription_canceled",
        gateway: "cakto",
        subscriptionExternalId: sub.externalId,
        at: new Date(),
        nextChargeAt: sub.nextChargeAt,
      });
    } catch {
      // Cakto already canceled; the webhook will settle the local state.
      logger.warn({ subscriptionId: sub.id }, "local cancel failed after Cakto cancel");
      return { error: "cancel.processing" };
    }
  }
  const done = await find();
  return done?.status === "canceled" && done.accessUntil ? { accessUntil: done.accessUntil } : { error: "cancel.failed" };
}
