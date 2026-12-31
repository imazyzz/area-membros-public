import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import webpush, { WebPushError } from "web-push";
import { getDb } from "@/db";
import { pushSubscriptions } from "@/db/schema";
import { getVapidPrivateKey, getVapidPublicKey, getVapidSubject } from "@/lib/env";
import { logger } from "@/lib/logger";

/** Same shape `public/sw.js` reads; `url` and `icon` must be same-origin paths. */
export type PushPayload = { title: string; body?: string; url?: string; icon?: string };
/** Every device of a product, or only those of some members (still scoped to the product). */
export type PushTarget = { productId: string; userIds?: string[] };

const BATCH = 20;
const TTL_SECONDS = 24 * 3600;

/** VAPID details, or null when any of the three variables is missing. */
export function pushConfig() {
  const publicKey = getVapidPublicKey();
  const privateKey = getVapidPrivateKey();
  const subject = getVapidSubject();
  return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null;
}

/**
 * Sends one payload to the target's subscriptions. Subscriptions the push service
 * reports as gone (404/410) are deleted; other failures are only counted and logged (status code only).
 */
export async function sendPush(target: PushTarget, payload: PushPayload) {
  const config = pushConfig();
  if (!config) return { error: "not_configured" as const };
  const db = getDb();
  const where = target.userIds
    ? and(eq(pushSubscriptions.productId, target.productId), inArray(pushSubscriptions.userId, target.userIds.length ? target.userIds : [""]))
    : eq(pushSubscriptions.productId, target.productId);
  // shortcut: loads every subscription of the target at once; page through them past ~50k devices.
  const subs = await db
    .select({ endpoint: pushSubscriptions.endpoint, p256dh: pushSubscriptions.p256dh, auth: pushSubscriptions.auth })
    .from(pushSubscriptions)
    .where(where);
  const body = JSON.stringify(payload);
  const options = { TTL: TTL_SECONDS, vapidDetails: config };
  const gone: string[] = [];
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < subs.length; i += BATCH) {
    const results = await Promise.allSettled(
      subs.slice(i, i + BATCH).map((s) => webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, options)),
    );
    results.forEach((r, j) => {
      if (r.status === "fulfilled") return void sent++;
      const status = r.reason instanceof WebPushError ? r.reason.statusCode : undefined;
      if (status === 404 || status === 410) return void gone.push(subs[i + j]!.endpoint);
      failed++;
      logger.warn({ status }, "push send failed");
    });
  }
  if (gone.length) await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.endpoint, gone));
  return { sent, failed, removed: gone.length };
}
