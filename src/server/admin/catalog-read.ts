import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import * as s from "@/db/schema";
import { signR2Get } from "@/server/r2";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const preview = (key: string | null) => (key ? signR2Get(key, 600) : null);

/** Page reads (caller ran requireAdmin()). shortcut: unbounded per product, fine for tens of modules; paginate past ~200. */
export async function getProductContent(productId: string) {
  if (!UUID.test(productId)) return null;
  const db = getDb();
  const [sections, modules] = await Promise.all([
    db.select().from(s.sections).where(eq(s.sections.productId, productId)).orderBy(asc(s.sections.position)),
    db.select({ id: s.modules.id, title: s.modules.title, kind: s.modules.kind, sectionId: s.modules.sectionId, coverKey: s.modules.coverKey })
      .from(s.modules).where(eq(s.modules.productId, productId)).orderBy(asc(s.modules.position)),
  ]);
  const covers = await Promise.all(modules.map((m) => preview(m.coverKey)));
  return { sections, modules: modules.map((m, i) => ({ ...m, coverUrl: covers[i] ?? null })) };
}

export async function getAdminModule(moduleId: string) {
  if (!UUID.test(moduleId)) return null;
  const db = getDb();
  const [mod] = await db.select().from(s.modules).where(eq(s.modules.id, moduleId));
  if (!mod) return null;
  const [items, links, offerables, sections] = await Promise.all([
    db.select().from(s.contentItems).where(eq(s.contentItems.moduleId, moduleId)).orderBy(asc(s.contentItems.position)),
    db.select({ offerableId: s.offerableModules.offerableId }).from(s.offerableModules).where(eq(s.offerableModules.moduleId, moduleId)),
    db.select({ id: s.offerables.id, name: s.offerables.name, kind: s.offerables.kind })
      .from(s.offerables).where(eq(s.offerables.productId, mod.productId)).orderBy(asc(s.offerables.name)),
    db.select().from(s.sections).where(eq(s.sections.productId, mod.productId)).orderBy(asc(s.sections.position)),
  ]);
  const files = items.length
    ? await db.select().from(s.contentFiles).where(inArray(s.contentFiles.itemId, items.map((i) => i.id)))
    : [];
  return {
    module: mod,
    coverUrl: await preview(mod.coverKey),
    items: items.map((i) => ({ ...i, files: files.filter((f) => f.itemId === i.id) })),
    offerables,
    linkedOfferableIds: links.map((l) => l.offerableId),
    sections,
  };
}

export async function getAdminBanners(productId: string) {
  if (!UUID.test(productId)) return [];
  const rows = await getDb().select().from(s.banners).where(eq(s.banners.productId, productId)).orderBy(asc(s.banners.position));
  return Promise.all(rows.map(async (b) => ({ ...b, imageUrl: await preview(b.imageKey), mobileImageUrl: await preview(b.mobileImageKey) })));
}
