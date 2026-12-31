import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { gatewayOffers, offerables, products } from "@/db/schema";

/** The product's offerables with their gateway offers (caller ran requireAdmin()). */
export async function listProductOfferables(productId: string) {
  const db = getDb();
  const rows = await db
    .select({ id: offerables.id, name: offerables.name, kind: offerables.kind, dependsOnOfferableId: offerables.dependsOnOfferableId, grantsMonthly: offerables.grantsMonthly })
    .from(offerables).where(eq(offerables.productId, productId)).orderBy(asc(offerables.name));
  const offers = rows.length
    ? await db.select().from(gatewayOffers).where(inArray(gatewayOffers.offerableId, rows.map((r) => r.id))).orderBy(asc(gatewayOffers.externalOfferId))
    : [];
  return rows.map((r) => ({ ...r, offers: offers.filter((o) => o.offerableId === r.id) }));
}

/** Every linked Cakto offer, for the webhook test. shortcut: unbounded, fine for a handful of products. */
export async function listCaktoOffers() {
  return getDb()
    .select({ externalOfferId: gatewayOffers.externalOfferId, offerable: offerables.name, kind: offerables.kind, product: products.name })
    .from(gatewayOffers)
    .innerJoin(offerables, eq(offerables.id, gatewayOffers.offerableId))
    .innerJoin(products, eq(products.id, offerables.productId))
    .where(eq(gatewayOffers.gateway, "cakto"))
    .orderBy(asc(products.name), asc(offerables.name));
}
