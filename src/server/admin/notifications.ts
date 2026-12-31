"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import * as s from "@/db/schema";
import type { MessageKey } from "@/i18n";
import { sendPush } from "@/server/push-send";
import { adminAction } from "./action";
import { audit } from "./audit";

export type NotifyResult = { ok: true; sent: number; failed: number; removed: number } | { error: MessageKey };

/** Broadcast to every device subscribed to the product. `url` is a same-origin path opened on tap. */
export const sendProductNotification = adminAction(
  z.object({
    productId: z.uuid(),
    title: z.string().trim().min(1).max(60),
    body: z.string().trim().max(200),
    url: z.string().trim().max(300).refine((v) => !v || /^\/(?![/\\])/.test(v), "same-origin path").transform((v) => v || "/"),
  }),
  async ({ productId, title, body, url }, { admin }): Promise<NotifyResult> => {
    const [product] = await getDb().select({ slug: s.products.slug }).from(s.products).where(eq(s.products.id, productId));
    if (!product) return { error: "product.notFound" };
    const result = await sendPush({ productId }, { title, body: body || undefined, url, icon: `/api/brand/${product.slug}/icon-192` });
    if ("error" in result) return { error: "notify.notConfigured" };
    await audit(admin.user.id, "send_push", null, { productId, ...result });
    return { ok: true, ...result };
  },
);
