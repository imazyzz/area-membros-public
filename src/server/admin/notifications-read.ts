import "server-only";
import { count, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { pushSubscriptions } from "@/db/schema";
import { pushConfig } from "@/server/push-send";

/** Page read (caller ran requireAdmin()): subscribed devices and whether sending is configured. */
export async function getPushStatus(productId: string) {
  const [row] = await getDb().select({ n: count() }).from(pushSubscriptions).where(eq(pushSubscriptions.productId, productId));
  return { devices: row?.n ?? 0, configured: pushConfig() !== null };
}
