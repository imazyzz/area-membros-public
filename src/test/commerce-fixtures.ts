import * as s from "@/db/schema";
import type { InternalEvent } from "@/server/commerce";
import { DEFAULT_THEME } from "@/theme/tokens";
import type { createTestDb } from "./db";

type Db = Awaited<ReturnType<typeof createTestDb>>["db"];
type Purchase = Extract<InternalEvent, { type: "purchase_approved" }>;

export const PAID_AT = new Date("2026-11-01T12:00:00Z");

/** Produto Base catalog: main, bump (depends on main), sub (subscription, depends on main), solo (main, unrelated). */
export async function seedCommerce(db: Db) {
  const [product] = await db
    .insert(s.products)
    .values({ slug: "produto-base", name: "Produto Base", hosts: ["app.example.test"], theme: DEFAULT_THEME })
    .returning();
  const pid = product!.id;
  const [main] = await db.insert(s.offerables).values({ productId: pid, slug: "trilha", name: "Trilha", kind: "main" }).returning();
  const mainId = main!.id;
  const rows = await db
    .insert(s.offerables)
    .values([
      { productId: pid, slug: "bump", name: "Bump", kind: "orderbump", dependsOnOfferableId: mainId },
      { productId: pid, slug: "mes", name: "Módulo do Mês", kind: "subscription", dependsOnOfferableId: mainId, grantsMonthly: true },
      { productId: pid, slug: "solo", name: "Solo", kind: "main" },
    ])
    .returning();
  const [bump, sub, solo] = rows.map((r) => r.id) as [string, string, string];
  const offer = (externalOfferId: string, offerableId: string, locale = "pt-BR") => ({
    gateway: "cakto", externalOfferId, offerableId, locale, checkoutUrl: `https://pay.test/${externalOfferId}`,
  });
  await db.insert(s.gatewayOffers).values([offer("o-main", mainId, "es"), offer("o-bump", bump), offer("o-sub", sub), offer("o-solo", solo)]);
  const [mod] = await db
    .insert(s.modules)
    .values({ productId: pid, slug: "m1", position: 1, title: { "pt-BR": "M1" }, description: { "pt-BR": "" }, kind: "standard" })
    .returning();
  return { productId: pid, mainId, bump, sub, solo, moduleId: mod!.id };
}

let n = 0;
export const nextEmail = () => `pessoa${++n}@example.test`;

export function purchase(over: Partial<Purchase> & { email: string }): Purchase {
  const { email, ...rest } = over;
  return {
    type: "purchase_approved",
    gateway: "cakto",
    transactionRef: `tx-${++n}`,
    externalOfferId: "o-main",
    customer: { email, name: "Ana Souza" },
    amountCents: 9700,
    currency: "BRL",
    paidAt: PAID_AT,
    ...rest,
  };
}
