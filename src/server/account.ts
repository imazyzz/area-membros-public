import "server-only";
import { and, asc, eq, gt } from "drizzle-orm";
import { getDb } from "@/db";
import { modules, offerables, subscriptions } from "@/db/schema";
import { type Locale, pick } from "@/i18n";

/** The member's subscriptions in this product, plus up to 3 monthly module titles not yet released (retention copy). */
export async function getAccount(userId: string, productId: string, locale: Locale) {
  const db = getDb();
  const subs = await db
    .select({ sub: subscriptions })
    .from(subscriptions)
    .innerJoin(offerables, eq(offerables.id, subscriptions.offerableId))
    .where(and(eq(subscriptions.userId, userId), eq(offerables.productId, productId)))
    .orderBy(asc(subscriptions.startedAt));
  const upcoming = await db
    .select({ title: modules.title })
    .from(modules)
    .where(and(eq(modules.productId, productId), eq(modules.kind, "monthly"), gt(modules.releasedAt, new Date())))
    .orderBy(asc(modules.releasedAt))
    .limit(3);
  return { subs: subs.map((r) => r.sub), upcomingTitles: upcoming.flatMap((m) => pick(locale, m.title) ?? []) };
}
