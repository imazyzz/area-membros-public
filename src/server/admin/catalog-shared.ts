import "server-only";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import * as s from "@/db/schema";
import type { Localized } from "@/db/schema/catalog";
import { LOCALES, type MessageKey } from "@/i18n";

export type CatalogResult = { ok: true; id?: string } | { error: MessageKey };
export type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/** `{ "pt-BR": "...", es: "", ... }` → only the non-empty locales. */
export const localized = (max: number) =>
  z.partialRecord(z.enum(LOCALES), z.string().trim().max(max))
    .transform((v): Localized => Object.fromEntries(Object.entries(v).filter(([, text]) => text)));

/** Requires text in the first locale (pt-BR), the one the member area ships today. */
export const requiredLocalized = (max: number) =>
  localized(max).refine((v) => Boolean(v[LOCALES[0]]), { message: "required" });

// Only https links leave the member area (opened in a new tab with noopener).
export const httpsLink = z.string().trim().max(500)
  .refine((v) => !v || URL.canParse(v) && new URL(v).protocol === "https:", "https only")
  .transform((v) => v || null);

export const direction = z.enum(["up", "down"]);

/** New order after moving `id` one step; null when it is already at that edge or not in the list. */
export function moveInList(ids: string[], id: string, dir: "up" | "down"): string[] | null {
  const i = ids.indexOf(id);
  const j = dir === "up" ? i - 1 : i + 1;
  if (i === -1 || j < 0 || j >= ids.length) return null;
  const out = [...ids];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}

/**
 * Rewrites positions 1..n in two passes (negative first) so unique (parent, position) constraints never
 * see a duplicate mid-transaction.
 */
export async function writeOrder(ids: string[], set: (id: string, position: number) => Promise<unknown>) {
  for (const [i, id] of ids.entries()) await set(id, -(i + 1));
  for (const [i, id] of ids.entries()) await set(id, i + 1);
}

export async function productSlug(productId: string): Promise<string | null> {
  const [row] = await getDb().select({ slug: s.products.slug }).from(s.products).where(eq(s.products.id, productId));
  return row?.slug ?? null;
}

/** The module with its product slug, or null. */
export async function moduleWithProduct(moduleId: string) {
  const [row] = await getDb()
    .select({ id: s.modules.id, productId: s.modules.productId, sectionId: s.modules.sectionId, slug: s.products.slug })
    .from(s.modules)
    .innerJoin(s.products, eq(s.products.id, s.modules.productId))
    .where(eq(s.modules.id, moduleId));
  return row ?? null;
}

/** Member pages and the admin both read the catalog. */
export const refresh = () => revalidatePath("/", "layout");
