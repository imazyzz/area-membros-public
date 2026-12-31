import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { progress } from "@/db/schema";

export type ItemProgress = { positionSec: number; completed: boolean; score: number | null };

/** Saved progress of one member for the given items, keyed by item id (kept out of the "use server" file). */
export async function getProgress(userId: string, itemIds: string[]): Promise<Record<string, ItemProgress>> {
  if (itemIds.length === 0) return {};
  const rows = await getDb()
    .select({ itemId: progress.itemId, positionSec: progress.positionSec, completed: progress.completed, score: progress.score })
    .from(progress)
    .where(and(eq(progress.userId, userId), inArray(progress.itemId, itemIds)));
  return Object.fromEntries(rows.map(({ itemId, ...p }) => [itemId, p]));
}
