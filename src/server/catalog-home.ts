import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import * as s from "@/db/schema";
import type { ProductPopup } from "@/db/schema/catalog";
import { type Locale, pick } from "@/i18n";
import { type CatalogModule, getMemberCatalog } from "./access";
import { signR2Get } from "./r2";

// shortcut: a fresh signature per request defeats the browser cache for covers/banners; switch to stable keys if traffic grows.
const IMAGE_TTL = 3600;

export type HomeModule = CatalogModule & { coverUrl: string | null };
export type HomeSection = { id: string | null; title: string | null; modules: HomeModule[] };
export type HomeBanner = { id: string; imageUrl: string; mobileImageUrl: string | null; href: string | null; alt: string };

/** Covers are not secret (the files stay protected), so locked and drip modules show theirs too. */
export async function withCovers(modules: CatalogModule[]): Promise<HomeModule[]> {
  const urls = await Promise.all(modules.map((m) => (m.coverKey ? signR2Get(m.coverKey, IMAGE_TTL) : null)));
  return modules.map((m, i) => ({ ...m, coverUrl: urls[i] ?? null }));
}

export async function getSections(productId: string, locale: Locale) {
  const rows = await getDb()
    .select({ id: s.sections.id, title: s.sections.title })
    .from(s.sections)
    .where(eq(s.sections.productId, productId))
    .orderBy(asc(s.sections.position));
  return rows.map((r) => ({ id: r.id, title: pick(locale, r.title) }));
}

/** Modules grouped by section in section order; modules without a section form a trailing untitled row. */
export function groupBySection(sections: { id: string; title: string | null }[], modules: HomeModule[]): HomeSection[] {
  const out: HomeSection[] = sections.map((sec) => ({ ...sec, modules: modules.filter((m) => m.sectionId === sec.id) }));
  const known = new Set(sections.map((sec) => sec.id));
  out.push({ id: null, title: null, modules: modules.filter((m) => !m.sectionId || !known.has(m.sectionId)) });
  return out.filter((sec) => sec.modules.length > 0);
}

export async function getBanners(productId: string, locale: Locale): Promise<HomeBanner[]> {
  const rows = await getDb()
    .select()
    .from(s.banners)
    .where(and(eq(s.banners.productId, productId), eq(s.banners.active, true)))
    .orderBy(asc(s.banners.position));
  return Promise.all(
    rows.map(async (b) => ({
      id: b.id,
      imageUrl: await signR2Get(b.imageKey, IMAGE_TTL),
      mobileImageUrl: b.mobileImageKey ? await signR2Get(b.mobileImageKey, IMAGE_TTL) : null,
      href: b.href,
      alt: pick(locale, b.alt) ?? "",
    })),
  );
}

/** Home data: active banners, modules (optionally only the open ones) grouped by section, and drip modules still to open. */
export async function getMemberHome(userId: string, productId: string, locale: Locale, onlyAvailable: boolean) {
  const [catalog, sections, banners] = await Promise.all([
    getMemberCatalog(userId, productId, locale),
    getSections(productId, locale),
    getBanners(productId, locale),
  ]);
  const modules = await withCovers(onlyAvailable ? catalog.filter((m) => m.access.state === "open") : catalog);
  // Bought but not open yet (drip bonus): announced on open even when the list is filtered.
  const upcoming = catalog.flatMap((m) => (m.access.state === "drip" ? [{ id: m.id, title: m.title, opensAt: m.access.opensAt }] : []));
  return { banners, sections: groupBySection(sections, modules), upcoming };
}

/** The product's admin pop-up in the member's locale; null when off or untranslated. */
export async function getHomePopup(popup: ProductPopup | null, locale: Locale) {
  const title = popup?.active ? pick(locale, popup.title) : null;
  if (!popup || !title) return null;
  return {
    version: popup.version,
    title,
    body: pick(locale, popup.body),
    ctaLabel: pick(locale, popup.ctaLabel),
    href: popup.href,
    imageUrl: popup.imageKey ? await signR2Get(popup.imageKey, IMAGE_TTL) : null,
  };
}

/** Case- and accent-insensitive match on module and item titles. */
export function searchCatalog(modules: CatalogModule[], query: string) {
  const norm = (v: string) => v.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const q = norm(query.trim());
  if (!q) return { modules: [], items: [] };
  return {
    modules: modules.filter((m) => m.title && norm(m.title).includes(q)),
    items: modules
      .filter((m) => m.access.state === "open")
      .flatMap((m) => m.items.filter((i) => i.title && i.hasFile && norm(i.title).includes(q)).map((i) => ({ ...i, module: m }))),
  };
}
