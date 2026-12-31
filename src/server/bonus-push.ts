import "server-only";
import { and, eq, isNotNull, isNull, min, sql } from "drizzle-orm";
import { getDb } from "@/db";
import * as s from "@/db/schema";
import { isLocale, LOCALES, pick, t } from "@/i18n";
import { pushConfig, sendPush } from "./push-send";

// Only modules that opened recently: a missed run still catches up, but old unlocks are never announced late.
const LOOKBACK_MS = 3 * 86_400_000;
// shortcut: caps one run; the next run picks up the rest. Raise or loop if a launch unlocks more at once.
const MAX_PER_RUN = 500;

/**
 * Pushes "your bonus is open" once per (member, drip module) whose opening time passed in the lookback window.
 * Opening time follows the access rule: earliest active entitlement granting the module + dripDays × 86 400 s.
 * Members with the module granted directly (it opened at once), blocked members and members without a
 * subscribed device of that product are skipped. The notice row is written before sending (at most once).
 */
export async function notifyOpenedBonuses(now: Date = new Date()) {
  if (!pushConfig()) return { error: "not_configured" as const };
  const db = getDb();
  const startedAt = min(s.entitlements.startedAt);
  const opensAt = sql<Date>`${startedAt} + ${s.modules.dripDays} * interval '86400 seconds'`;
  const rows = await db
    .select({
      userId: s.entitlements.userId, locale: s.user.locale,
      moduleId: s.modules.id, productId: s.modules.productId, slug: s.products.slug, title: s.modules.title,
    })
    .from(s.entitlements)
    .innerJoin(s.offerableModules, eq(s.offerableModules.offerableId, s.entitlements.offerableId))
    .innerJoin(s.modules, eq(s.modules.id, s.offerableModules.moduleId))
    .innerJoin(s.products, eq(s.products.id, s.modules.productId))
    .innerJoin(s.user, eq(s.user.id, s.entitlements.userId))
    .leftJoin(s.pushDripNotices, and(eq(s.pushDripNotices.userId, s.entitlements.userId), eq(s.pushDripNotices.moduleId, s.modules.id)))
    .where(and(
      eq(s.entitlements.status, "active"),
      isNotNull(s.modules.dripDays),
      isNull(s.user.blockedAt),
      isNull(s.pushDripNotices.userId),
      sql`exists (select 1 from ${s.pushSubscriptions} ps where ps.user_id = ${s.entitlements.userId} and ps.product_id = ${s.modules.productId})`,
      sql`not exists (select 1 from ${s.entitlements} e2 where e2.user_id = ${s.entitlements.userId} and e2.module_id = ${s.modules.id} and e2.status = 'active')`,
    ))
    .groupBy(s.entitlements.userId, s.user.locale, s.modules.id, s.products.slug)
    .having(and(
      sql`${opensAt} <= ${now.toISOString()}::timestamptz`,
      sql`${opensAt} > ${new Date(now.getTime() - LOOKBACK_MS).toISOString()}::timestamptz`,
    ))
    .limit(MAX_PER_RUN);

  let notified = 0;
  for (const r of rows) {
    const [claimed] = await db.insert(s.pushDripNotices).values({ userId: r.userId, moduleId: r.moduleId })
      .onConflictDoNothing().returning({ userId: s.pushDripNotices.userId });
    if (!claimed) continue;
    const locale = isLocale(r.locale) ? r.locale : LOCALES[0];
    const title = pick(locale, r.title) ?? r.title[LOCALES[0]] ?? "";
    await sendPush({ productId: r.productId, userIds: [r.userId] }, {
      title: t(locale, "push.bonusTitle", { title }),
      body: t(locale, "push.bonusBody"),
      url: `/modulo/${r.moduleId}`,
      icon: `/api/brand/${r.slug}/icon-192`,
    });
    notified++;
  }
  return { notified };
}
