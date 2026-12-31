import "server-only";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import * as s from "@/db/schema";
import { LOCALES, type MessageKey } from "@/i18n";
import { logger } from "@/lib/logger";
import { type CaktoOffer, caktoListOffers } from "@/server/gateways/cakto/api";
import { defineOperation } from "@/server/catalog/operations";
import { audit } from "@/server/admin/audit";
import { type CatalogResult } from "@/server/admin/catalog-shared";

const KINDS = ["main", "orderbump", "upsell", "downsell", "subscription"] as const;
const GATEWAY = "cakto";

/** "Módulo do Mês" → "modulo-do-mes"; never empty. */
function slugify(name: string) {
  const base = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  return base || "oferta";
}

async function productOf(offerableId: string) {
  const [row] = await getDb().select({ productId: s.offerables.productId }).from(s.offerables).where(eq(s.offerables.id, offerableId));
  return row?.productId ?? null;
}

/** New sellable item of a product (what a gateway offer grants). */
export const createOfferable = defineOperation(
  z.object({
    productId: z.uuid(), name: z.string().trim().min(1).max(100), kind: z.enum(KINDS),
    dependsOnOfferableId: z.uuid().nullable(), grantsMonthly: z.boolean(),
  }),
  async ({ productId, name, kind, dependsOnOfferableId, grantsMonthly }, { admin }): Promise<CatalogResult> => {
    const db = getDb();
    const siblings = await db.select({ id: s.offerables.id, slug: s.offerables.slug }).from(s.offerables).where(eq(s.offerables.productId, productId));
    if (dependsOnOfferableId && !siblings.some((o) => o.id === dependsOnOfferableId)) return { error: "admin.invalidInput" };
    const [product] = await db.select({ id: s.products.id }).from(s.products).where(eq(s.products.id, productId));
    if (!product) return { error: "product.notFound" };
    const base = slugify(name);
    const taken = new Set(siblings.map((o) => o.slug));
    let slug = base;
    for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
    const id = await db.transaction(async (tx) => {
      const [row] = await tx.insert(s.offerables).values({ productId, slug, name, kind, dependsOnOfferableId, grantsMonthly }).returning({ id: s.offerables.id });
      await audit(admin.user.id, "create_offerable", null, { productId, offerableId: row!.id, kind }, tx);
      return row!.id;
    });
    return { ok: true, id };
  },
);

/** Existing purchases retain their access/refund rules; renaming is always allowed. */
export const updateOfferable = defineOperation(
  z.object({
    offerableId: z.uuid(), name: z.string().trim().min(1).max(100), kind: z.enum(KINDS),
    dependsOnOfferableId: z.uuid().nullable(), grantsMonthly: z.boolean(),
  }),
  async ({ offerableId, ...fields }, { admin }): Promise<CatalogResult> => {
    const productId = await productOf(offerableId);
    if (!productId) return { error: "admin.invalidInput" };
    return getDb().transaction(async (tx) => {
      // Serialize graph edits for this product so concurrent changes cannot create a cycle.
      await tx.select({ id: s.products.id }).from(s.products).where(eq(s.products.id, productId)).for("update");
      const siblings = await tx.select({
        id: s.offerables.id, kind: s.offerables.kind,
        dependsOnOfferableId: s.offerables.dependsOnOfferableId, grantsMonthly: s.offerables.grantsMonthly,
      }).from(s.offerables).where(eq(s.offerables.productId, productId));
      const current = siblings.find((o) => o.id === offerableId);
      if (!current) return { error: "admin.invalidInput" };
      const seen = new Set([offerableId]);
      let next = fields.dependsOnOfferableId;
      while (next) {
        if (seen.has(next)) return { error: "admin.invalidInput" };
        seen.add(next);
        const dependency = siblings.find((o) => o.id === next);
        if (!dependency) return { error: "admin.invalidInput" };
        next = dependency.dependsOnOfferableId;
      }
      if (current.kind !== fields.kind || current.dependsOnOfferableId !== fields.dependsOnOfferableId || current.grantsMonthly !== fields.grantsMonthly) {
        const [used] = await tx.select({ id: s.entitlements.id }).from(s.entitlements).where(eq(s.entitlements.offerableId, offerableId)).limit(1);
        const [sub] = await tx.select({ id: s.subscriptions.id }).from(s.subscriptions).where(eq(s.subscriptions.offerableId, offerableId)).limit(1);
        if (used || sub) return { error: "offers.inUse" };
      }
      await tx.update(s.offerables).set(fields).where(eq(s.offerables.id, offerableId));
      await audit(admin.user.id, "update_offerable", null, { productId, offerableId, ...fields }, tx);
      return { ok: true };
    });
  },
);

/** Only an offerable nobody bought and nothing depends on: its entitlements would cascade away with it. */
export const deleteOfferable = defineOperation(
  z.object({ offerableId: z.uuid() }),
  async ({ offerableId }, { admin }): Promise<CatalogResult> => {
    const db = getDb();
    const [used] = await db.select({ id: s.entitlements.id }).from(s.entitlements).where(eq(s.entitlements.offerableId, offerableId)).limit(1);
    const [sub] = await db.select({ id: s.subscriptions.id }).from(s.subscriptions).where(eq(s.subscriptions.offerableId, offerableId)).limit(1);
    const [dep] = await db.select({ id: s.offerables.id }).from(s.offerables).where(eq(s.offerables.dependsOnOfferableId, offerableId)).limit(1);
    if (used || sub || dep) return { error: "offers.inUse" };
    const deleted = await db.transaction(async (tx) => {
      const rows = await tx.delete(s.offerables).where(eq(s.offerables.id, offerableId)).returning({ productId: s.offerables.productId });
      if (rows[0]) await audit(admin.user.id, "delete_offerable", null, { productId: rows[0].productId, offerableId }, tx);
      return rows.length > 0;
    });
    if (!deleted) return { error: "admin.invalidInput" };
    return { ok: true };
  },
);

/** Links (or updates) a Cakto offer to an offerable. An offer id already linked elsewhere is refused. */
export const linkGatewayOffer = defineOperation(
  z.object({
    offerableId: z.uuid(),
    externalOfferId: z.string().trim().min(1).max(100).regex(/^[A-Za-z0-9_-]+$/),
    locale: z.enum(LOCALES),
    checkoutUrl: z.string().trim().max(500).refine((v) => URL.canParse(v) && new URL(v).protocol === "https:"),
  }),
  async ({ offerableId, externalOfferId, locale, checkoutUrl }, { admin }): Promise<CatalogResult> => {
    const db = getDb();
    if (!(await productOf(offerableId))) return { error: "admin.invalidInput" };
    const where = and(eq(s.gatewayOffers.gateway, GATEWAY), eq(s.gatewayOffers.externalOfferId, externalOfferId));
    const [existing] = await db.select({ offerableId: s.gatewayOffers.offerableId }).from(s.gatewayOffers).where(where);
    if (existing && existing.offerableId !== offerableId) return { error: "offers.taken" };
    await db.transaction(async (tx) => {
      await tx.insert(s.gatewayOffers).values({ gateway: GATEWAY, externalOfferId, offerableId, locale, checkoutUrl })
        .onConflictDoUpdate({ target: [s.gatewayOffers.gateway, s.gatewayOffers.externalOfferId], set: { locale, checkoutUrl } });
      await audit(admin.user.id, "link_gateway_offer", null, { offerableId, gateway: GATEWAY, externalOfferId }, tx);
    });
    return { ok: true };
  },
);

/** Unlinks a Cakto offer; access already granted stays (it belongs to the offerable). */
export const unlinkGatewayOffer = defineOperation(
  z.object({ externalOfferId: z.string().trim().min(1).max(100) }),
  async ({ externalOfferId }, { admin }): Promise<CatalogResult> => {
    await getDb().transaction(async (tx) => {
      await tx.delete(s.gatewayOffers).where(and(eq(s.gatewayOffers.gateway, GATEWAY), eq(s.gatewayOffers.externalOfferId, externalOfferId)));
      await audit(admin.user.id, "unlink_gateway_offer", null, { gateway: GATEWAY, externalOfferId }, tx);
    });
    return { ok: true };
  },
);

export type FetchedOffer = CaktoOffer & { linkedTo: string | null };

/** The Cakto account's offers, each with the offerable it is already linked to (any product). */
export const fetchCaktoOffers = defineOperation(
  z.object({}),
  async (): Promise<{ ok: true; offers: FetchedOffer[] } | { error: MessageKey }> => {
    let offers: CaktoOffer[];
    try {
      offers = await caktoListOffers();
    } catch (err) {
      logger.warn({ err: (err as Error).message }, "cakto offers fetch failed");
      return { error: "offers.caktoFailed" };
    }
    const linked = await getDb()
      .select({ id: s.gatewayOffers.externalOfferId, name: s.offerables.name, product: s.products.name })
      .from(s.gatewayOffers)
      .innerJoin(s.offerables, eq(s.offerables.id, s.gatewayOffers.offerableId))
      .innerJoin(s.products, eq(s.products.id, s.offerables.productId))
      .where(eq(s.gatewayOffers.gateway, GATEWAY));
    const names = new Map(linked.map((l) => [l.id, `${l.product} · ${l.name}`]));
    return { ok: true, offers: offers.map((o) => ({ ...o, linkedTo: names.get(o.id) ?? null })) };
  },
);
