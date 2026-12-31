import "server-only";
import { and, asc, eq, exists, gt, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import * as s from "@/db/schema";
import { LOCALES } from "@/i18n";
import { validateTheme } from "@/theme/tokens";

const pagination = { cursor: z.uuid().optional(), limit: z.number().int().min(1).max(100).default(25) };
export const listMcpProductsSchema = z.strictObject(pagination);
export const getMcpProductSchema = z.strictObject({
  productId: z.uuid(),
  section: z.enum(["product", "sections", "modules", "items", "offerables", "banners", "popup"]),
  ...pagination,
});
export const validateMcpProductSchema = z.strictObject({ productId: z.uuid() });
const productFields = {
  id: s.products.id, slug: s.products.slug, name: s.products.name, revision: s.products.revision, hosts: s.products.hosts,
  theme: s.products.theme, emailFrom: s.products.emailFrom, replyTo: s.products.replyTo,
};
const moduleFields = {
  id: s.modules.id, productId: s.modules.productId, slug: s.modules.slug,
  position: s.modules.position, title: s.modules.title, description: s.modules.description,
  coverKey: s.modules.coverKey, kind: s.modules.kind, releasedAt: s.modules.releasedAt,
  dripDays: s.modules.dripDays, sectionId: s.modules.sectionId,
};
const itemFields = {
  id: s.contentItems.id, moduleId: s.contentItems.moduleId, position: s.contentItems.position,
  type: s.contentItems.type, title: s.contentItems.title, body: s.contentItems.body,
};
const offerableFields = {
  id: s.offerables.id, productId: s.offerables.productId, slug: s.offerables.slug,
  name: s.offerables.name, kind: s.offerables.kind,
  dependsOnOfferableId: s.offerables.dependsOnOfferableId, grantsMonthly: s.offerables.grantsMonthly,
};
const fileFields = {
  itemId: s.contentFiles.itemId, locale: s.contentFiles.locale,
  r2Key: s.contentFiles.r2Key, videoUrl: s.contentFiles.videoUrl, externalUrl: s.contentFiles.externalUrl,
};
const invalid = { error: "invalid_input" } as const;
const missing = { error: "catalog.notFound" } as const;
const SCAN_LIMIT = 1000;
function page<T extends { id: string }>(rows: T[], limit: number) {
  const entries = rows.slice(0, limit);
  return { entries, nextCursor: rows.length > limit ? entries.at(-1)!.id : null };
}
async function findProduct(productId: string) {
  const [product] = await getDb().select(productFields).from(s.products).where(eq(s.products.id, productId));
  return product;
}

/** Internal reads: the transport must verify the administrative actor and products:read scope. */
export async function listMcpProducts(raw: unknown) {
  const parsed = listMcpProductsSchema.safeParse(raw);
  if (!parsed.success) return invalid;
  const { cursor, limit } = parsed.data;
  const rows = await getDb().select(productFields).from(s.products)
    .where(cursor ? gt(s.products.id, cursor) : undefined).orderBy(asc(s.products.id)).limit(limit + 1);
  const result = page(rows, limit);
  return { products: result.entries, nextCursor: result.nextCursor };
}

export async function getMcpProduct(raw: unknown) {
  const parsed = getMcpProductSchema.safeParse(raw);
  if (!parsed.success) return invalid;
  const { productId, section, cursor, limit } = parsed.data;
  const product = await findProduct(productId);
  if (!product) return missing;
  if (section === "product") return { product };
  const db = getDb();
  if (section === "popup") {
    const [row] = await db.select({ popup: s.products.popup }).from(s.products).where(eq(s.products.id, productId));
    return { popup: row!.popup };
  }
  if (section === "sections") {
    const rows = await db.select({ id: s.sections.id, productId: s.sections.productId,
      title: s.sections.title, position: s.sections.position }).from(s.sections)
      .where(and(eq(s.sections.productId, productId), cursor ? gt(s.sections.id, cursor) : undefined))
      .orderBy(asc(s.sections.id)).limit(limit + 1);
    return page(rows, limit);
  }
  if (section === "banners") {
    const rows = await db.select({ id: s.banners.id, productId: s.banners.productId, position: s.banners.position,
      imageKey: s.banners.imageKey, mobileImageKey: s.banners.mobileImageKey, href: s.banners.href,
      alt: s.banners.alt, active: s.banners.active }).from(s.banners)
      .where(and(eq(s.banners.productId, productId), cursor ? gt(s.banners.id, cursor) : undefined))
      .orderBy(asc(s.banners.id)).limit(limit + 1);
    return page(rows, limit);
  }
  if (section === "modules") {
    const rows = await db.select(moduleFields).from(s.modules)
      .where(and(eq(s.modules.productId, productId), cursor ? gt(s.modules.id, cursor) : undefined))
      .orderBy(asc(s.modules.id)).limit(limit + 1);
    const result = page(rows, limit);
    const links = result.entries.length ? await db.select({ moduleId: s.offerableModules.moduleId,
      offerableId: s.offerableModules.offerableId }).from(s.offerableModules)
      .innerJoin(s.offerables, eq(s.offerables.id, s.offerableModules.offerableId))
      .where(and(inArray(s.offerableModules.moduleId, result.entries.map((m) => m.id)), eq(s.offerables.productId, productId)))
      .orderBy(asc(s.offerableModules.moduleId), asc(s.offerableModules.offerableId)).limit(SCAN_LIMIT + 1) : [];
    return { ...result, offerableModules: links.slice(0, SCAN_LIMIT), linksTruncated: links.length > SCAN_LIMIT };
  }
  if (section === "offerables") {
    const rows = await db.select(offerableFields).from(s.offerables)
      .where(and(eq(s.offerables.productId, productId), cursor ? gt(s.offerables.id, cursor) : undefined))
      .orderBy(asc(s.offerables.id)).limit(limit + 1);
    const result = page(rows, limit);
    const links = result.entries.length ? await db.select({ offerableId: s.gatewayOffers.offerableId,
      gateway: s.gatewayOffers.gateway, externalOfferId: s.gatewayOffers.externalOfferId,
      locale: s.gatewayOffers.locale, checkoutUrl: s.gatewayOffers.checkoutUrl }).from(s.gatewayOffers)
      .where(inArray(s.gatewayOffers.offerableId, result.entries.map((o) => o.id)))
      .orderBy(asc(s.gatewayOffers.offerableId), asc(s.gatewayOffers.gateway), asc(s.gatewayOffers.externalOfferId))
      .limit(SCAN_LIMIT + 1) : [];
    return { ...result, gatewayOffers: links.slice(0, SCAN_LIMIT), linksTruncated: links.length > SCAN_LIMIT };
  }
  const rows = await db.select(itemFields).from(s.contentItems)
    .innerJoin(s.modules, eq(s.modules.id, s.contentItems.moduleId))
    .where(and(eq(s.modules.productId, productId), cursor ? gt(s.contentItems.id, cursor) : undefined))
    .orderBy(asc(s.contentItems.id)).limit(limit + 1);
  const result = page(rows, limit);
  const files = result.entries.length ? await db.select(fileFields).from(s.contentFiles)
    .where(and(inArray(s.contentFiles.itemId, result.entries.map((i) => i.id)), inArray(s.contentFiles.locale, [...LOCALES])))
    .orderBy(asc(s.contentFiles.itemId), asc(s.contentFiles.locale)).limit(limit * LOCALES.length) : [];
  return { ...result, entries: result.entries.map((item) => ({ ...item, files: files.filter((f) => f.itemId === item.id) })) };
}

export async function validateMcpProduct(raw: unknown) {
  const parsed = validateMcpProductSchema.safeParse(raw);
  if (!parsed.success) return invalid;
  const { productId } = parsed.data;
  const product = await findProduct(productId);
  if (!product) return missing;
  const db = getDb();
  const [modules, items, offerables] = await Promise.all([
    db.select({ id: s.modules.id, kind: s.modules.kind, releasedAt: s.modules.releasedAt,
      hasOfferable: exists(db.select({ one: sql`1` }).from(s.offerableModules)
        .innerJoin(s.offerables, eq(s.offerables.id, s.offerableModules.offerableId))
        .where(and(eq(s.offerableModules.moduleId, s.modules.id), eq(s.offerables.productId, productId)))) })
      .from(s.modules).where(eq(s.modules.productId, productId)).orderBy(asc(s.modules.id)).limit(SCAN_LIMIT + 1),
    db.select(itemFields).from(s.contentItems).innerJoin(s.modules, eq(s.modules.id, s.contentItems.moduleId))
      .where(eq(s.modules.productId, productId)).orderBy(asc(s.contentItems.id)).limit(SCAN_LIMIT + 1),
    db.select({ id: s.offerables.id, hasGateway: exists(db.select({ one: sql`1` }).from(s.gatewayOffers)
      .where(eq(s.gatewayOffers.offerableId, s.offerables.id))) }).from(s.offerables)
      .where(eq(s.offerables.productId, productId)).orderBy(asc(s.offerables.id)).limit(SCAN_LIMIT + 1),
  ]);
  const checkedItems = items.slice(0, SCAN_LIMIT);
  const files = checkedItems.length ? await db.select(fileFields).from(s.contentFiles)
    .where(and(inArray(s.contentFiles.itemId, checkedItems.map((i) => i.id)), inArray(s.contentFiles.locale, [...LOCALES])))
    .limit(SCAN_LIMIT * LOCALES.length) : [];
  const issues: { code: string; field: string; id?: string; locale?: string }[] = [];
  if (!product.hosts.length) issues.push({ code: "missing_hosts", field: "hosts" });
  if (!product.emailFrom?.trim()) issues.push({ code: "missing_email_from", field: "emailFrom" });
  const theme = validateTheme(product.theme);
  if (!theme.ok) for (const error of theme.errors) issues.push({ code: "invalid_theme", field: error });
  for (const mod of modules.slice(0, SCAN_LIMIT)) {
    if (!mod.hasOfferable) issues.push({ code: "module_without_offerable", field: "offerableIds", id: mod.id });
    if (mod.kind === "monthly" && !mod.releasedAt) issues.push({ code: "monthly_without_release", field: "releasedAt", id: mod.id });
  }
  for (const offerable of offerables.slice(0, SCAN_LIMIT)) {
    if (!offerable.hasGateway) issues.push({ code: "missing_gateway_link", field: "gatewayOffers", id: offerable.id });
  }
  for (const item of checkedItems) {
    const locales = LOCALES.filter((locale) => locale === "pt-BR" || Boolean(item.title[locale]?.trim()));
    for (const locale of locales) {
      if (!item.title[locale]?.trim()) issues.push({ code: "missing_title", field: "title", id: item.id, locale });
      const file = files.find((f) => f.itemId === item.id && f.locale === locale);
      if (!(item.type === "video" ? file?.videoUrl?.trim() : item.type === "link" ? file?.externalUrl?.trim() : file?.r2Key?.trim())) {
        issues.push({ code: "missing_file", field: "files", id: item.id, locale });
      }
    }
  }
  const truncated = [modules, items, offerables].some((rows) => rows.length > SCAN_LIMIT);
  return { productId, configured: !issues.length && !truncated, issues, truncated,
    checked: { modules: Math.min(modules.length, SCAN_LIMIT), items: checkedItems.length, offerables: Math.min(offerables.length, SCAN_LIMIT) },
    unverified: ["dns", "smtp", "external_gateway", "stored_objects", "video_availability"] };
}
