import "server-only";
import { z } from "zod";
import { getDb } from "@/db";
import { products } from "@/db/schema";
import { audit } from "@/server/admin/audit";
import { HEADING_FONTS, validateTheme } from "@/theme/tokens";

const color = z.string().regex(/^#[0-9a-f]{6}$/i).transform((value) => value.toLowerCase());

export const createProductSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  slug: z.string().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  accent: color,
  background: color,
  surface: color,
  text: color,
  headingFont: z.enum(HEADING_FONTS),
});

/** Internal service: the transport must authenticate the admin before supplying actorId. */
export async function createCatalogProduct(raw: unknown, actorId: string) {
  const parsed = createProductSchema.safeParse(raw);
  if (!parsed.success) return { error: "invalid_input" } as const;
  const { name, slug, ...colors } = parsed.data;
  const theme = { ...colors, logoKey: "", faviconKey: "" };
  if (!validateTheme(theme).ok) return { error: "product.themeInvalid" } as const;

  return getDb().transaction(async (tx) => {
    const [product] = await tx.insert(products).values({ name, slug, theme })
      .onConflictDoNothing({ target: products.slug }).returning({ id: products.id });
    if (!product) return { error: "product.slugTaken" } as const;
    await audit(actorId, "create_product", null, { productId: product.id, slug }, tx);
    return { ok: true, id: product.id } as const;
  });
}
