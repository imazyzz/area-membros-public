import { count, eq } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedCatalog } from "../../scripts/seed-catalog";
import { contentFiles, contentItems, gatewayOffers, modules, offerableModules, offerables, products } from "@/db/schema";
import { validateTheme } from "@/theme/tokens";
import keys from "./fixtures/catalog-item-keys.json";
import modulesJson from "../../scripts/catalog/produto-base/modules.json";
import { createTestDb } from "./db";

let t: Awaited<ReturnType<typeof createTestDb>>;
const total = async () => {
  const n = async (table: PgTable) => (await t.db.select({ c: count() }).from(table))[0]!.c;
  return [await n(products), await n(offerables), await n(modules), await n(offerableModules), await n(contentItems), await n(contentFiles), await n(gatewayOffers)];
};

beforeAll(async () => {
  t = await createTestDb();
  await seedCatalog(t.db);
});
afterAll(() => t.close());

describe("seedCatalog", () => {
  it("creates 13 modules by kind and a valid theme", async () => {
    const rows = await t.db.select().from(modules);
    const by = (k: string) => rows.filter((m) => m.kind === k).length;
    expect([rows.length, by("standard"), by("monthly"), by("bonus"), by("trail")]).toEqual([13, 10, 1, 1, 1]);
    const [p] = await t.db.select().from(products);
    expect(p?.slug).toBe("produto-base");
    expect(p?.hosts).toEqual([]);
    expect(validateTheme(p!.theme).ok).toBe(true);
    expect(p!.theme.logoKey).toBe("produto-base/brand/logo.png");
  });

  it("builds the trail, audio lessons and timed bonus", async () => {
    const items = await t.db.select({ slug: modules.slug, kind: modules.kind, type: contentItems.type, body: contentItems.body, dripDays: modules.dripDays })
      .from(contentItems).innerJoin(modules, eq(modules.id, contentItems.moduleId));
    expect(items.filter((i) => i.slug === "trilha-pratica" && i.type === "audio" && i.body)).toHaveLength(21);
    const audios = items.filter((i) => i.type === "audio" && (i.kind === "standard" || i.kind === "monthly"));
    expect(audios).toHaveLength(110);
    expect(items.filter((i) => i.slug === "material-extra")).toHaveLength(1);
    expect(items.find((i) => i.slug === "material-extra")?.dripDays).toBe(8);
  });

  it("keeps every file key under the pt-BR prefix, covers aside", async () => {
    const files = await t.db.select().from(contentFiles);
    expect(files.length).toBeGreaterThan(130);
    expect(files.every((f) => f.locale === "pt-BR" && f.r2Key?.startsWith("produto-base/pt-BR/"))).toBe(true);
    expect(files.some((f) => f.r2Key === "produto-base/pt-BR/audio/Aula 1.03 - Exemplo com espacos.mp3")).toBe(true);
    const covers = (await t.db.select({ k: modules.coverKey }).from(modules)).filter((m) => m.k);
    expect(covers).toHaveLength(10);
  });

  it("maps Cakto offers and offerables", async () => {
    const offers = await t.db.select({ id: gatewayOffers.externalOfferId, url: gatewayOffers.checkoutUrl, slug: offerables.slug })
      .from(gatewayOffers).innerJoin(offerables, eq(offerables.id, gatewayOffers.offerableId));
    expect(Object.fromEntries(offers.map((o) => [o.id, [o.slug, o.url]]))).toEqual({
      demo001: ["principal", "https://checkout.example.com/oferta_1"],
      demo002: ["trilha", "https://checkout.example.com/oferta_2"],
      demo003: ["modulo-do-mes", "https://checkout.example.com/oferta_3"],
    });
    const o = await t.db.select().from(offerables);
    const monthly = o.find((x) => x.slug === "modulo-do-mes");
    expect(monthly?.grantsMonthly).toBe(true);
    expect(monthly?.dependsOnOfferableId).toBe(o.find((x) => x.slug === "principal")?.id);
  });

  it("preserves operator-owned product fields (hosts, theme, name, emailFrom) on reseed", async () => {
    const [before] = await t.db.select().from(products);
    const edited = { hosts: ["membros.example.com"], name: "Produto Base X", emailFrom: "X <x@example.com>", theme: { ...before!.theme, accent: "#00ff00", logoKey: "produto-base/brand/logo-1.png" } };
    await t.db.update(products).set(edited).where(eq(products.slug, "produto-base"));
    await seedCatalog(t.db);
    const [p] = await t.db.select().from(products);
    expect(p).toMatchObject(edited);
    await t.db.update(products).set({ hosts: before!.hosts, name: before!.name, emailFrom: before!.emailFrom, theme: before!.theme }).where(eq(products.slug, "produto-base"));
  });

  it("keeps item order append-only (position -> r2Key pinned)", () => {
    const now = Object.fromEntries(modulesJson.map((m) => [m.slug, m.items.map((i) => i.r2Key)]));
    for (const [slug, pinned] of Object.entries(keys as Record<string, string[]>)) {
      expect(now[slug]?.slice(0, pinned.length), slug).toEqual(pinned);
    }
  });

  it("is idempotent", async () => {
    const before = await total();
    await seedCatalog(t.db);
    expect(await total()).toEqual(before);
  });
});
