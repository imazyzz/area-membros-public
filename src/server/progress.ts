"use server";

import { sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { progress } from "@/db/schema";
import { isLocale } from "@/i18n";
import { canAccessItem } from "./access";
import { requireMember } from "./session";

type Result = { ok: boolean };

const progressInput = z.object({ itemId: z.uuid(), positionSec: z.number().finite().min(0).max(86_400), completed: z.boolean() });
const trailInput = z.object({ itemId: z.uuid(), done: z.boolean(), score: z.number().int().min(0).max(10).nullable() });

// Both actions re-check access on every call: a revoked member stops writing at once.
async function memberWithAccess(itemId: string): Promise<{ userId: string; moduleKind: string } | null> {
  const { user } = await requireMember();
  if (!isLocale(user.locale)) return null;
  const access = await canAccessItem(user.id, itemId, user.locale);
  return access.ok ? { userId: user.id, moduleKind: access.moduleKind } : null;
}

/**
 * Audio position; `completed` never goes back to false once heard to the end.
 * Trail items ignore `completed`: only the member's "Feito" (saveTrailDay) owns it.
 */
export async function saveProgress(itemId: string, positionSec: number, completed: boolean): Promise<Result> {
  const input = progressInput.safeParse({ itemId, positionSec, completed });
  if (!input.success) return { ok: false };
  const access = await memberWithAccess(input.data.itemId);
  if (!access) return { ok: false };
  const { userId } = access;
  const positionSecInt = Math.floor(input.data.positionSec);
  const heard = access.moduleKind !== "trail" && input.data.completed;
  await getDb()
    .insert(progress)
    .values({ userId, itemId: input.data.itemId, positionSec: positionSecInt, completed: heard })
    .onConflictDoUpdate({
      target: [progress.userId, progress.itemId],
      set: { positionSec: positionSecInt, completed: sql`${progress.completed} or excluded.completed` },
    });
  return { ok: true };
}

/** Trail day: done flag and the 0–10 score (null clears it). */
export async function saveTrailDay(itemId: string, done: boolean, score: number | null): Promise<Result> {
  const input = trailInput.safeParse({ itemId, done, score });
  if (!input.success) return { ok: false };
  const access = await memberWithAccess(input.data.itemId);
  if (!access) return { ok: false };
  const { userId } = access;
  await getDb()
    .insert(progress)
    .values({ userId, itemId: input.data.itemId, completed: input.data.done, score: input.data.score })
    .onConflictDoUpdate({
      target: [progress.userId, progress.itemId],
      set: { completed: input.data.done, score: input.data.score },
    });
  return { ok: true };
}
