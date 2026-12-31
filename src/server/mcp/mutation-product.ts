import "server-only";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { banners, contentItems, mcpAssetUpload, modules, offerables, sections } from "@/db/schema";

/** The row's product, never an unrelated product ID supplied next to a child ID. */
export async function mutationProduct(tool: string, raw: unknown, actorId: string): Promise<string | null> {
  if (tool === "create_product") return null;
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  const db = getDb();
  if (typeof data.ticketId === "string") {
    const [ticket] = await db.select({ productId: mcpAssetUpload.productId, actorId: mcpAssetUpload.actorId }).from(mcpAssetUpload).where(eq(mcpAssetUpload.id, data.ticketId));
    return ticket?.actorId === actorId ? ticket.productId : null;
  }
  if (typeof data.itemId === "string") {
    const [item] = await db.select({ productId: modules.productId }).from(contentItems)
      .innerJoin(modules, eq(contentItems.moduleId, modules.id)).where(eq(contentItems.id, data.itemId));
    return item?.productId ?? null;
  }
  for (const [key, table] of [["moduleId", modules], ["sectionId", sections], ["offerableId", offerables], ["bannerId", banners]] as const) {
    const id = data[key];
    if (typeof id === "string") {
      const [row] = await db.select({ productId: table.productId }).from(table).where(eq(table.id, id));
      return row?.productId ?? null;
    }
  }
  return typeof data.productId === "string" ? data.productId : null;
}
