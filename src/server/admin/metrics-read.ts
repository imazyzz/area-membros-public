import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { offerables, subscriptions, user } from "@/db/schema";
import { subscriptionMetrics } from "./metrics";

const PAGE_SIZE = 25;
const STATUSES = ["active", "past_due", "canceled", "refunded"] as const;
export type SubscriptionStatus = (typeof STATUSES)[number];

/** Page reads (caller ran requireAdmin()). */
export async function getSubscriptionDashboard(now = new Date()) {
  // shortcut: loads every subscription to compute metrics in JS; move to SQL aggregates when the table outgrows a few thousand rows.
  const rows = await getDb()
    .select({ status: subscriptions.status, amountCents: subscriptions.amountCents, currency: subscriptions.currency, startedAt: subscriptions.startedAt, canceledAt: subscriptions.canceledAt })
    .from(subscriptions);
  return subscriptionMetrics(rows, now);
}

export async function listSubscriptions({ page, status }: { page: number; status?: string }) {
  const db = getDb();
  const filter = STATUSES.find((s) => s === status);
  const where = filter ? eq(subscriptions.status, filter) : undefined;
  const [{ total } = { total: 0 }] = await db.select({ total: sql<number>`count(*)::int` }).from(subscriptions).where(where);
  const items = await db
    .select({
      id: subscriptions.id, userId: subscriptions.userId, email: user.email, offerable: offerables.name, status: subscriptions.status,
      amountCents: subscriptions.amountCents, currency: subscriptions.currency, startedAt: subscriptions.startedAt, nextChargeAt: subscriptions.nextChargeAt,
    })
    .from(subscriptions)
    .innerJoin(user, eq(user.id, subscriptions.userId))
    .innerJoin(offerables, eq(offerables.id, subscriptions.offerableId))
    .where(where)
    .orderBy(desc(subscriptions.startedAt), desc(subscriptions.id))
    .limit(PAGE_SIZE)
    .offset((Math.max(1, Math.floor(page) || 1) - 1) * PAGE_SIZE);
  return { items, total, pageSize: PAGE_SIZE };
}
