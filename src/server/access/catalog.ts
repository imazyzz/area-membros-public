import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import * as s from "@/db/schema";
import { getDb } from "@/db";
import { type Locale, pick } from "@/i18n";
import { type ModuleAccess, resolveModuleAccess } from "./rules";

/** Content URLs are included only for open modules; locked and drip items reveal no destination. */
export type CatalogItem = {
  id: string; type: string; title: string | null; position: number; hasFile: boolean; videoUrl: string | null; externalUrl: string | null; done: boolean;
};
export type CatalogModule = {
  id: string;
  slug: string;
  kind: string;
  title: string | null;
  description: string | null;
  coverKey: string | null;
  dripDays: number | null;
  sectionId: string | null;
  access: ModuleAccess;
  /** Completed vs available (with a file in the member's locale) items. */
  progress: { done: number; total: number };
  checkoutUrl: string | null;
  items: CatalogItem[];
};

/** Loads the product's modules and resolves access for one member (fixed number of queries). */
async function loadAccess(userId: string, productId: string, now: Date) {
  const db = getDb();
  const [modules, offerables, links, ents, subs] = await Promise.all([
    db.select().from(s.modules).where(eq(s.modules.productId, productId)).orderBy(asc(s.modules.position)),
    db.select().from(s.offerables).where(eq(s.offerables.productId, productId)),
    db
      .select({ offerableId: s.offerableModules.offerableId, moduleId: s.offerableModules.moduleId })
      .from(s.offerableModules)
      .innerJoin(s.modules, eq(s.modules.id, s.offerableModules.moduleId))
      .where(eq(s.modules.productId, productId)),
    db
      .select({ offerableId: s.entitlements.offerableId, moduleId: s.entitlements.moduleId, startedAt: s.entitlements.startedAt })
      .from(s.entitlements)
      .where(and(eq(s.entitlements.userId, userId), eq(s.entitlements.status, "active"))),
    db.select().from(s.subscriptions).where(eq(s.subscriptions.userId, userId)),
  ]);
  const access = resolveModuleAccess({
    now,
    modules,
    entitlements: ents,
    offerableModules: links,
    offerables,
    monthlyOfferableIds: offerables.filter((o) => o.grantsMonthly).map((o) => o.id),
    subscriptions: subs,
  });
  return { modules, access };
}

export async function getMemberCatalog(
  userId: string,
  productId: string,
  locale: Locale,
  now: Date = new Date(),
): Promise<CatalogModule[]> {
  const db = getDb();
  const { modules, access } = await loadAccess(userId, productId, now);
  const visible = modules.filter((m) => access.has(m.id));
  if (visible.length === 0) return [];

  const lockedIds = [
    ...new Set(
      visible.flatMap((m) => {
        const a = access.get(m.id);
        return a?.state === "locked" && a.offerableId ? [a.offerableId] : [];
      }),
    ),
  ];
  const [items, offers] = await Promise.all([
    db
      .select({
        id: s.contentItems.id,
        moduleId: s.contentItems.moduleId,
        type: s.contentItems.type,
        title: s.contentItems.title,
        position: s.contentItems.position,
        r2Key: s.contentFiles.r2Key,
        videoUrl: s.contentFiles.videoUrl,
        externalUrl: s.contentFiles.externalUrl,
        done: sql<boolean>`coalesce(${s.progress.completed}, false)`,
      })
      .from(s.contentItems)
      // One file row at most per (item, locale): the primary key.
      .leftJoin(s.contentFiles, and(eq(s.contentFiles.itemId, s.contentItems.id), eq(s.contentFiles.locale, locale)))
      .leftJoin(s.progress, and(eq(s.progress.itemId, s.contentItems.id), eq(s.progress.userId, userId)))
      .where(inArray(s.contentItems.moduleId, visible.map((m) => m.id)))
      .orderBy(asc(s.contentItems.position)),
    lockedIds.length
      ? db
          .select({ offerableId: s.gatewayOffers.offerableId, checkoutUrl: s.gatewayOffers.checkoutUrl })
          .from(s.gatewayOffers)
          .where(and(inArray(s.gatewayOffers.offerableId, lockedIds), eq(s.gatewayOffers.locale, locale)))
          .orderBy(asc(s.gatewayOffers.gateway), asc(s.gatewayOffers.externalOfferId))
      : Promise.resolve([]),
  ]);
  const urlByOfferable = new Map<string, string>();
  for (const o of offers) if (!urlByOfferable.has(o.offerableId)) urlByOfferable.set(o.offerableId, o.checkoutUrl);

  return visible.map((m) => {
    const a = access.get(m.id)!;
    const own = items
      .filter((i) => i.moduleId === m.id)
      .map((i) => ({
        id: i.id,
        type: i.type,
        title: pick(locale, i.title),
        position: i.position,
        hasFile: i.r2Key !== null || i.videoUrl !== null || i.externalUrl !== null,
        externalUrl: a.state === "open" && i.type === "link" ? i.externalUrl : null,
        videoUrl: a.state === "open" && i.type === "video" ? i.videoUrl : null,
        done: i.done,
      }));
    const available = own.filter((i) => i.hasFile);
    return {
      id: m.id,
      slug: m.slug,
      kind: m.kind,
      title: pick(locale, m.title),
      description: pick(locale, m.description),
      coverKey: m.coverKey,
      dripDays: m.dripDays,
      sectionId: m.sectionId,
      access: a,
      progress: { done: available.filter((i) => i.done).length, total: available.length },
      checkoutUrl: a.state === "locked" && a.offerableId ? (urlByOfferable.get(a.offerableId) ?? null) : null,
      items: own,
    };
  });
}

/** Ok only when the item's module is open for the member and a file exists in `locale` (no fallback locale). */
export async function canAccessItem(
  userId: string,
  itemId: string,
  locale: Locale,
  now: Date = new Date(),
): Promise<{ ok: true; r2Key: string | null; type: string; moduleKind: string } | { ok: false }> {
  const db = getDb();
  const [row] = await db
    .select({ moduleId: s.contentItems.moduleId, type: s.contentItems.type, moduleKind: s.modules.kind, productId: s.modules.productId })
    .from(s.contentItems)
    .innerJoin(s.modules, eq(s.modules.id, s.contentItems.moduleId))
    .where(eq(s.contentItems.id, itemId));
  if (!row) return { ok: false };
  const { access } = await loadAccess(userId, row.productId, now);
  if (access.get(row.moduleId)?.state !== "open") return { ok: false };
  const [file] = await db
    .select({ r2Key: s.contentFiles.r2Key })
    // A video row has no r2Key: access (and progress) still counts, but /api/files has nothing to sign.
    .from(s.contentFiles)
    .where(and(eq(s.contentFiles.itemId, itemId), eq(s.contentFiles.locale, locale)));
  return file ? { ok: true, r2Key: file.r2Key, type: row.type, moduleKind: row.moduleKind } : { ok: false };
}
