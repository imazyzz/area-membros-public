import "server-only";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import * as s from "@/db/schema";
import { defineOperation } from "@/server/catalog/operations";
import { audit } from "@/server/admin/audit";
import { type CatalogResult, httpsLink as href, localized, productSlug } from "@/server/admin/catalog-shared";
import { verifyUpload } from "@/server/admin/upload-check";

async function currentPopup(productId: string) {
  const [row] = await getDb().select({ popup: s.products.popup }).from(s.products).where(eq(s.products.id, productId));
  return row ? { popup: row.popup } : null;
}

/** Text, link and visibility; keeps the image. A new version makes members who already saw it see it again. */
export const savePopup = defineOperation(
  z.object({
    productId: z.uuid(), active: z.boolean(), title: localized(120), body: localized(1000), ctaLabel: localized(40), href,
  }),
  async ({ productId, ...fields }, { admin }): Promise<CatalogResult> => {
    const found = await currentPopup(productId);
    if (!found) return { error: "product.notFound" };
    // An active pop-up needs a title in the shipped locale.
    if (fields.active && !fields.title["pt-BR"]) return { error: "admin.invalidInput" };
    const popup = { ...fields, imageKey: found.popup?.imageKey ?? null, version: Date.now() };
    await getDb().transaction(async (tx) => {
      await tx.update(s.products).set({ popup }).where(eq(s.products.id, productId));
      await audit(admin.user.id, "update_popup", null, { productId, active: popup.active }, tx);
    });
    return { ok: true };
  },
);

/** Sets (verified upload) or removes (null) the pop-up image. */
export const setPopupImage = defineOperation(
  z.object({ productId: z.uuid(), imageKey: z.string().max(300).nullable() }),
  async ({ productId, imageKey }, { admin }): Promise<CatalogResult> => {
    const found = await currentPopup(productId);
    if (!found) return { error: "product.notFound" };
    if (!found.popup) return { error: "popup.saveFirst" };
    const slug = await productSlug(productId);
    if (imageKey && (!slug || !(await verifyUpload(slug, "popup", imageKey)))) return { error: "upload.invalid" };
    await getDb().transaction(async (tx) => {
      await tx.update(s.products).set({ popup: { ...found.popup!, imageKey, version: Date.now() } }).where(eq(s.products.id, productId));
      await audit(admin.user.id, "update_popup_image", null, { productId, removed: !imageKey }, tx);
    });
    return { ok: true };
  },
);
