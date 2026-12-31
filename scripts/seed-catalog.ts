import { eq } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import {
  contentFiles, contentItems, gatewayOffers, modules, offerableModules, offerables, products,
} from "../src/db/schema";
import type * as schema from "../src/db/schema";
import { DEFAULT_THEME, validateTheme } from "../src/theme/tokens";
import modulesData from "./catalog/produto-base/modules.json";
import offersData from "./catalog/produto-base/offers.json";
import productData from "./catalog/produto-base/product.json";

type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
const LOCALE = "pt-BR";

function id(row: { id: string } | undefined, what: string) {
  if (!row) throw new Error(`seed: ${what} not found`);
  return row.id;
}

function offerableId(ids: Map<string, string>, slug: string) {
  const found = ids.get(slug);
  if (!found) throw new Error(`seed: offerable ${slug} not found`);
  return found;
}

/** Idempotent: inserts the product once, upserts the catalog by natural keys inside one transaction. Never deletes rows removed from the JSON. */
export async function seedCatalog(db: Db): Promise<void> {
  const theme = validateTheme(DEFAULT_THEME);
  if (!theme.ok) throw new Error(`seed: invalid theme: ${theme.errors.join("; ")}`);
  await db.transaction(async (tx) => {
    // Insert-only: after the first seed, name/theme/hosts/emailFrom belong to the operator (/admin/produtos).
    await tx
      .insert(products)
      .values({ slug: productData.slug, name: productData.name, hosts: productData.hosts, theme: DEFAULT_THEME, emailFrom: productData.emailFrom })
      .onConflictDoNothing({ target: products.slug });
    const [product] = await tx.select({ id: products.id }).from(products).where(eq(products.slug, productData.slug));
    const productId = id(product, "product");

    const offerableIds = new Map<string, string>();
    for (const o of productData.offerables) {
      const values = {
        productId, slug: o.slug, name: o.name, kind: o.kind, grantsMonthly: o.grantsMonthly,
        dependsOnOfferableId: o.dependsOn ? offerableId(offerableIds, o.dependsOn) : null,
      };
      const [row] = await tx
        .insert(offerables)
        .values(values)
        .onConflictDoUpdate({ target: [offerables.productId, offerables.slug], set: values })
        .returning({ id: offerables.id });
      offerableIds.set(o.slug, id(row, o.slug));
    }

    for (const m of modulesData) {
      const values = {
        productId, slug: m.slug, position: m.position, kind: m.kind, title: m.title, description: m.description,
        coverKey: m.coverKey, releasedAt: m.releasedAt ? new Date(m.releasedAt) : null,
        dripDays: m.dripDays ?? null,
      };
      const [row] = await tx
        .insert(modules)
        .values(values)
        .onConflictDoUpdate({ target: [modules.productId, modules.slug], set: values })
        .returning({ id: modules.id });
      const moduleId = id(row, m.slug);

      // Monthly modules open through the offerable's grantsMonthly, so they have no offerable_modules row.
      if (m.offerable) {
        await tx.insert(offerableModules).values({ offerableId: offerableId(offerableIds, m.offerable), moduleId }).onConflictDoNothing();
      }

      for (const item of m.items) {
        const itemValues = { moduleId, position: item.position, type: item.type, title: item.title, body: "body" in item ? item.body : null };
        const [saved] = await tx
          .insert(contentItems)
          .values(itemValues)
          .onConflictDoUpdate({ target: [contentItems.moduleId, contentItems.position], set: itemValues })
          .returning({ id: contentItems.id });
        await tx
          .insert(contentFiles)
          .values({ itemId: id(saved, `${m.slug}#${item.position}`), locale: LOCALE, r2Key: item.r2Key })
          .onConflictDoUpdate({ target: [contentFiles.itemId, contentFiles.locale], set: { r2Key: item.r2Key } });
      }
    }

    for (const g of offersData.gatewayOffers) {
      const values = {
        gateway: g.gateway, externalOfferId: g.externalOfferId, locale: g.locale, checkoutUrl: g.checkoutUrl,
        offerableId: offerableId(offerableIds, g.offerable),
      };
      await tx
        .insert(gatewayOffers)
        .values(values)
        .onConflictDoUpdate({ target: [gatewayOffers.gateway, gatewayOffers.externalOfferId], set: values });
    }
  });
}

// CLI: run with `pnpm db:seed`. Dynamic import keeps `server-only` out of tests.
async function main() {
  const { closeDatabase, getDb } = await import("../src/db");
  try {
    await seedCatalog(getDb());
    console.log("catalog seed ok");
  } finally {
    await closeDatabase();
  }
}

if (process.argv[1]?.endsWith("seed-catalog.ts")) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
