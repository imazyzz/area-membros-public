"use server";

import { z } from "zod";
import { getDb } from "@/db";
import { pushSubscriptions } from "@/db/schema";
import { getMember } from "./session";
import { currentProduct } from "./product";

const b64url = z.string().regex(/^[A-Za-z0-9_-]+=*$/).max(200);
const subscription = z.object({
  // Push services are always https; the endpoint is the subscription's identity.
  endpoint: z.url({ protocol: /^https$/ }).max(1000),
  keys: z.object({ p256dh: b64url, auth: b64url }),
});

/** Stores the signed-in member's browser push subscription for the current product (re-subscribing updates it). */
export async function savePushSubscription(raw: unknown): Promise<{ ok: boolean }> {
  const member = await getMember();
  if (!member) return { ok: false };
  const parsed = subscription.safeParse(raw);
  if (!parsed.success) return { ok: false };
  const { endpoint, keys } = parsed.data;
  const product = await currentProduct();
  const row = { userId: member.user.id, productId: product.id, p256dh: keys.p256dh, auth: keys.auth };
  await getDb().insert(pushSubscriptions).values({ endpoint, ...row })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: row });
  return { ok: true };
}
