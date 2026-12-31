import "server-only";

import { and, asc, eq, max } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import * as s from "@/db/schema";
import { LOCALES } from "@/i18n";
import { toEmbedUrl } from "@/lib/video";
import { defineOperation } from "@/server/catalog/operations";
import { audit } from "@/server/admin/audit";
import { type CatalogResult, direction, httpsLink, moduleWithProduct, moveInList, requiredLocalized, writeOrder } from "@/server/admin/catalog-shared";
import { verifyUpload } from "@/server/admin/upload-check";

const ITEM_TYPES = ["audio", "pdf", "video", "link", "xlsx"] as const;

async function itemWithProduct(itemId: string) {
  const [row] = await getDb()
    .select({ id: s.contentItems.id, type: s.contentItems.type, moduleId: s.contentItems.moduleId, slug: s.products.slug })
    .from(s.contentItems)
    .innerJoin(s.modules, eq(s.modules.id, s.contentItems.moduleId))
    .innerJoin(s.products, eq(s.products.id, s.modules.productId))
    .where(eq(s.contentItems.id, itemId));
  return row ?? null;
}

export const createItem = defineOperation(
  z.object({ moduleId: z.uuid(), type: z.enum(ITEM_TYPES), title: requiredLocalized(200) }),
  async ({ moduleId, type, title }, { admin }): Promise<CatalogResult> => {
    if (!(await moduleWithProduct(moduleId))) return { error: "catalog.notFound" };
    const id = await getDb().transaction(async (tx) => {
      const [last] = await tx.select({ n: max(s.contentItems.position) }).from(s.contentItems).where(eq(s.contentItems.moduleId, moduleId));
      const [row] = await tx.insert(s.contentItems).values({ moduleId, type, title, position: (last?.n ?? 0) + 1 })
        .returning({ id: s.contentItems.id });
      await audit(admin.user.id, "create_item", null, { moduleId, itemId: row!.id, type }, tx);
      return row!.id;
    });
    return { ok: true, id };
  },
);

/** Changing the type drops the files of the old type (a PDF key is not an audio). */
export const updateItem = defineOperation(
  z.object({ itemId: z.uuid(), type: z.enum(ITEM_TYPES), title: requiredLocalized(200) }),
  async ({ itemId, type, title }, { admin, allowFileRemoval }): Promise<CatalogResult> => {
    return getDb().transaction(async (tx) => {
      const [item] = await tx.select({ type: s.contentItems.type }).from(s.contentItems)
        .where(eq(s.contentItems.id, itemId)).for("update");
      if (!item) return { error: "catalog.notFound" };
      if (type !== item.type && allowFileRemoval === false) return { error: "catalog.confirmFileRemoval" };
      await tx.update(s.contentItems).set({ type, title }).where(eq(s.contentItems.id, itemId));
      if (type !== item.type) await tx.delete(s.contentFiles).where(eq(s.contentFiles.itemId, itemId));
      await audit(admin.user.id, "update_item", null, { itemId, type }, tx);
      return { ok: true };
    });
  },
);

export const deleteItem = defineOperation(z.object({ itemId: z.uuid() }), async ({ itemId }, { admin }): Promise<CatalogResult> => {
  const ok = await getDb().transaction(async (tx) => {
    const [row] = await tx.delete(s.contentItems).where(eq(s.contentItems.id, itemId)).returning({ moduleId: s.contentItems.moduleId });
    if (row) await audit(admin.user.id, "delete_item", null, { itemId, moduleId: row.moduleId }, tx);
    return Boolean(row);
  });
  if (!ok) return { error: "catalog.notFound" };
  return { ok: true };
});

export const moveItem = defineOperation(z.object({ itemId: z.uuid(), dir: direction }), async ({ itemId, dir }): Promise<CatalogResult> => {
  const item = await itemWithProduct(itemId);
  if (!item) return { error: "catalog.notFound" };
  await getDb().transaction(async (tx) => {
    const ids = (await tx.select({ id: s.contentItems.id }).from(s.contentItems)
      .where(eq(s.contentItems.moduleId, item.moduleId)).orderBy(asc(s.contentItems.position))).map((r) => r.id);
    const order = moveInList(ids, itemId, dir);
    // unique (module_id, position): writeOrder goes through negative slots first.
    if (order) await writeOrder(order, (id, position) => tx.update(s.contentItems).set({ position }).where(eq(s.contentItems.id, id)));
  });
  return { ok: true };
});

async function saveFile(adminId: string, itemId: string, locale: string, file: { r2Key: string | null; videoUrl: string | null; externalUrl: string | null }) {
  await getDb().transaction(async (tx) => {
    await tx.insert(s.contentFiles).values({ itemId, locale, ...file })
      .onConflictDoUpdate({ target: [s.contentFiles.itemId, s.contentFiles.locale], set: file });
    await audit(adminId, "set_item_file", null, { itemId, locale }, tx);
  });
}

/** Private catalog file of one locale, uploaded with requestUpload and verified here. */
export const setItemFile = defineOperation(
  z.object({ itemId: z.uuid(), locale: z.enum(LOCALES), key: z.string().max(300) }),
  async ({ itemId, locale, key }, { admin }): Promise<CatalogResult> => {
    const item = await itemWithProduct(itemId);
    if (!item) return { error: "catalog.notFound" };
    if (item.type !== "pdf" && item.type !== "audio" && item.type !== "xlsx") return { error: "catalog.wrongType" };
    if (!(await verifyUpload(item.slug, item.type, key))) return { error: "upload.invalid" };
    await saveFile(admin.user.id, itemId, locale, { r2Key: key, videoUrl: null, externalUrl: null });
    return { ok: true };
  },
);

export const setItemVideo = defineOperation(
  z.object({ itemId: z.uuid(), locale: z.enum(LOCALES), url: z.string().max(500) }),
  async ({ itemId, locale, url }, { admin }): Promise<CatalogResult> => {
    const item = await itemWithProduct(itemId);
    if (!item) return { error: "catalog.notFound" };
    if (item.type !== "video") return { error: "catalog.wrongType" };
    const embed = toEmbedUrl(url);
    if (!embed) return { error: "catalog.badVideoUrl" };
    await saveFile(admin.user.id, itemId, locale, { r2Key: null, videoUrl: embed, externalUrl: null });
    return { ok: true };
  },
);

export const setItemLink = defineOperation(
  z.object({ itemId: z.uuid(), locale: z.enum(LOCALES), url: httpsLink.refine((v) => v !== null) }),
  async ({ itemId, locale, url }, { admin }): Promise<CatalogResult> => {
    const item = await itemWithProduct(itemId);
    if (!item) return { error: "catalog.notFound" };
    if (item.type !== "link") return { error: "catalog.wrongType" };
    await saveFile(admin.user.id, itemId, locale, { r2Key: null, videoUrl: null, externalUrl: url });
    return { ok: true };
  },
);

/** The item shows "Em breve" in that locale again. */
export const clearItemFile = defineOperation(
  z.object({ itemId: z.uuid(), locale: z.enum(LOCALES) }),
  async ({ itemId, locale }, { admin }): Promise<CatalogResult> => {
    await getDb().transaction(async (tx) => {
      await tx.delete(s.contentFiles).where(and(eq(s.contentFiles.itemId, itemId), eq(s.contentFiles.locale, locale)));
      await audit(admin.user.id, "clear_item_file", null, { itemId, locale }, tx);
    });
    return { ok: true };
  },
);
