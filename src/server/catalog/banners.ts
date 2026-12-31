import "server-only";

import { asc, eq, max } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import * as s from "@/db/schema";
import { defineOperation } from "@/server/catalog/operations";
import { audit } from "@/server/admin/audit";
import { type CatalogResult, httpsLink as href, direction, localized, moveInList, productSlug, writeOrder } from "@/server/admin/catalog-shared";
import { verifyUpload } from "@/server/admin/upload-check";

async function bannerSlug(bannerId: string) {
  const [row] = await getDb().select({ productId: s.banners.productId }).from(s.banners).where(eq(s.banners.id, bannerId));
  return row ? { productId: row.productId, slug: await productSlug(row.productId) } : null;
}

export const createBanner = defineOperation(
  z.object({ productId: z.uuid(), imageKey: z.string().max(300), mobileImageKey: z.string().max(300).nullable(), href, alt: localized(200) }),
  async ({ productId, imageKey, mobileImageKey, href: link, alt }, { admin }): Promise<CatalogResult> => {
    const slug = await productSlug(productId);
    if (!slug) return { error: "product.notFound" };
    if (!(await verifyUpload(slug, "banner", imageKey))) return { error: "upload.invalid" };
    if (mobileImageKey && !(await verifyUpload(slug, "banner", mobileImageKey))) return { error: "upload.invalid" };
    const id = await getDb().transaction(async (tx) => {
      const [last] = await tx.select({ n: max(s.banners.position) }).from(s.banners).where(eq(s.banners.productId, productId));
      const [row] = await tx.insert(s.banners)
        .values({ productId, imageKey, mobileImageKey, href: link, alt, position: (last?.n ?? 0) + 1 })
        .returning({ id: s.banners.id });
      await audit(admin.user.id, "create_banner", null, { productId, bannerId: row!.id }, tx);
      return row!.id;
    });
    return { ok: true, id };
  },
);

/** Text, link and visibility; new image keys only when sent (null mobile key removes the mobile image). */
export const updateBanner = defineOperation(
  z.object({
    bannerId: z.uuid(), href, alt: localized(200), active: z.boolean(),
    imageKey: z.string().max(300).optional(), mobileImageKey: z.string().max(300).nullable().optional(),
  }),
  async ({ bannerId, href: link, alt, active, imageKey, mobileImageKey }, { admin }): Promise<CatalogResult> => {
    const banner = await bannerSlug(bannerId);
    if (!banner?.slug) return { error: "catalog.notFound" };
    if (imageKey && !(await verifyUpload(banner.slug, "banner", imageKey))) return { error: "upload.invalid" };
    if (mobileImageKey && !(await verifyUpload(banner.slug, "banner", mobileImageKey))) return { error: "upload.invalid" };
    await getDb().transaction(async (tx) => {
      await tx.update(s.banners).set({
        href: link, alt, active,
        ...(imageKey ? { imageKey } : {}),
        ...(mobileImageKey !== undefined ? { mobileImageKey } : {}),
      }).where(eq(s.banners.id, bannerId));
      await audit(admin.user.id, "update_banner", null, { bannerId, active }, tx);
    });
    return { ok: true };
  },
);

export const deleteBanner = defineOperation(z.object({ bannerId: z.uuid() }), async ({ bannerId }, { admin }): Promise<CatalogResult> => {
  const ok = await getDb().transaction(async (tx) => {
    const [row] = await tx.delete(s.banners).where(eq(s.banners.id, bannerId)).returning({ id: s.banners.id });
    if (row) await audit(admin.user.id, "delete_banner", null, { bannerId }, tx);
    return Boolean(row);
  });
  if (!ok) return { error: "catalog.notFound" };
  return { ok: true };
});

export const moveBanner = defineOperation(z.object({ bannerId: z.uuid(), dir: direction }), async ({ bannerId, dir }): Promise<CatalogResult> => {
  const banner = await bannerSlug(bannerId);
  if (!banner) return { error: "catalog.notFound" };
  await getDb().transaction(async (tx) => {
    const ids = (await tx.select({ id: s.banners.id }).from(s.banners)
      .where(eq(s.banners.productId, banner.productId)).orderBy(asc(s.banners.position))).map((r) => r.id);
    const order = moveInList(ids, bannerId, dir);
    if (order) await writeOrder(order, (id, position) => tx.update(s.banners).set({ position }).where(eq(s.banners.id, id)));
  });
  return { ok: true };
});
