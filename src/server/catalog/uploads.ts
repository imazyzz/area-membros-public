import "server-only";

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { products } from "@/db/schema";
import { signR2Put } from "@/server/r2";
import { defineOperation } from "@/server/catalog/operations";
import { extFor, mimeFor, PURPOSES, type Purpose } from "@/server/admin/upload-check";

export type UploadTicket = { ok: true; url: string; key: string; mime: string } | { error: "upload.badType" | "upload.tooLarge" | "product.notFound" };

/**
 * Step 1 of every catalog upload: a 10-minute PUT URL for a server-chosen key. The browser then PUTs the file
 * straight to R2, and the action that saves the key re-checks it with verifyUpload (size + magic bytes).
 */
export const requestUpload = defineOperation(
  z.object({
    productId: z.uuid(),
    purpose: z.enum(Object.keys(PURPOSES) as [Purpose, ...Purpose[]]),
    mime: z.string().max(100),
    size: z.number().int().positive(),
  }),
  async ({ productId, purpose, mime, size }): Promise<UploadTicket> => {
    const ext = extFor(purpose, mime);
    if (!ext) return { error: "upload.badType" };
    if (size > PURPOSES[purpose].max) return { error: "upload.tooLarge" };
    const [product] = await getDb().select({ slug: products.slug }).from(products).where(eq(products.id, productId));
    if (!product) return { error: "product.notFound" };
    const key = `${product.slug}/${PURPOSES[purpose].dir}/${randomUUID()}.${ext}`;
    const type = mimeFor(purpose, ext);
    return { ok: true, key, mime: type, url: await signR2Put(key, type, size, 600) };
  },
);
