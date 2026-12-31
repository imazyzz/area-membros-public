import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { DEFAULT_THEME } from "@/theme/tokens";
import { createTestDb } from "./db";
import { type AccessInput, resolveModuleAccess } from "@/server/access/rules";

let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ getDb: () => t.db }));
const { getMemberCatalog, canAccessItem } = await import("@/server/access");

const NOW = new Date("2026-12-01T00:00:00Z");
const d = (x: string) => new Date(x);

function run(over: Partial<AccessInput>) {
  return resolveModuleAccess({
    now: NOW,
    modules: [],
    entitlements: [],
    offerableModules: [],
    offerables: [
      { id: "main", kind: "main" },
      { id: "bump", kind: "orderbump" },
      { id: "up", kind: "upsell" },
      { id: "sub", kind: "subscription" },
    ],
    monthlyOfferableIds: ["sub"],
    subscriptions: [],
    ...over,
  });
}
const mod = (id: string, over: Partial<AccessInput["modules"][number]> = {}) => ({
  id, kind: "standard", releasedAt: null, dripDays: null, ...over,
});

describe("resolveModuleAccess", () => {
  it("opens a module for an entitlement of a linked offerable", () => {
    const r = run({
      modules: [mod("m1")],
      offerableModules: [{ offerableId: "main", moduleId: "m1" }],
      entitlements: [{ offerableId: "main", moduleId: null, startedAt: d("2026-11-01T00:00:00Z") }],
    });
    expect(r.get("m1")).toEqual({ state: "open" });
  });

  it("opens a module for an avulso entitlement, ignoring dripDays", () => {
    const r = run({
      modules: [mod("m1", { dripDays: 8 })],
      entitlements: [{ offerableId: null, moduleId: "m1", startedAt: d("2026-11-30T00:00:00Z") }],
    });
    expect(r.get("m1")).toEqual({ state: "open" });
  });

  it("drips: startedAt 2026-11-25 + 8 days opens 2026-12-03", () => {
    const r = run({
      modules: [mod("bonus", { kind: "bonus", dripDays: 8 })],
      offerableModules: [{ offerableId: "main", moduleId: "bonus" }],
      entitlements: [{ offerableId: "main", moduleId: null, startedAt: d("2026-11-25T00:00:00Z") }],
    });
    expect(r.get("bonus")).toEqual({ state: "drip", opensAt: d("2026-12-03T00:00:00Z") });
  });

  it("drip opens exactly at opensAt and uses the earliest entitlement", () => {
    const base = {
      modules: [mod("a", { dripDays: 8 })],
      offerableModules: [{ offerableId: "main", moduleId: "a" }, { offerableId: "up", moduleId: "a" }],
    };
    const ents = [
      { offerableId: "main", moduleId: null, startedAt: d("2026-11-23T00:00:00Z") },
      { offerableId: "up", moduleId: null, startedAt: d("2026-11-30T00:00:00Z") },
    ];
    expect(run({ ...base, entitlements: ents, now: d("2026-12-01T00:00:00Z") }).get("a")).toEqual({ state: "open" });
    expect(run({ ...base, entitlements: ents, now: d("2026-11-30T23:59:59Z") }).get("a")).toEqual({
      state: "drip", opensAt: d("2026-12-01T00:00:00Z"),
    });
  });

  it("locks without entitlement, choosing offerable by kind order", () => {
    const r = run({
      modules: [mod("m1"), mod("m2"), mod("m3")],
      offerableModules: [
        { offerableId: "bump", moduleId: "m1" }, { offerableId: "up", moduleId: "m1" }, { offerableId: "main", moduleId: "m1" },
        { offerableId: "bump", moduleId: "m2" }, { offerableId: "up", moduleId: "m2" },
      ],
    });
    expect(r.get("m1")).toEqual({ state: "locked", offerableId: "main" });
    expect(r.get("m2")).toEqual({ state: "locked", offerableId: "up" });
    expect(r.get("m3")).toEqual({ state: "locked", offerableId: null });
  });

  describe("monthly", () => {
    const m = mod("mes", { kind: "monthly", releasedAt: d("2026-10-01T00:00:00Z") });
    const sub = (over: Partial<AccessInput["subscriptions"][number]>) => ({
      offerableId: "sub", status: "active", pastDueAt: null, accessUntil: null, ...over,
    });

    it("active subscription opens released module (subscribed 2026-11-15)", () => {
      expect(run({ modules: [m], subscriptions: [sub({})] }).get("mes")).toEqual({ state: "open" });
    });
    it("canceled opens only releasedAt <= accessUntil", () => {
      const subs = [sub({ status: "canceled", accessUntil: d("2026-11-30T00:00:00Z") })];
      const dec = mod("dez", { kind: "monthly", releasedAt: d("2026-12-01T00:00:00Z") });
      const r = run({ modules: [m, dec], subscriptions: subs });
      expect(r.get("mes")).toEqual({ state: "open" });
      expect(r.get("dez")).toEqual({ state: "locked", offerableId: "sub" });
    });
    it("past_due opens only releasedAt <= pastDueAt", () => {
      const subs = [sub({ status: "past_due", pastDueAt: d("2026-09-30T00:00:00Z") })];
      expect(run({ modules: [m], subscriptions: subs }).get("mes")).toEqual({ state: "locked", offerableId: "sub" });
    });
    it("no subscription or refunded is locked", () => {
      expect(run({ modules: [m] }).get("mes")).toEqual({ state: "locked", offerableId: "sub" });
      expect(run({ modules: [m], subscriptions: [sub({ status: "refunded" })] }).get("mes")).toEqual({
        state: "locked", offerableId: "sub",
      });
    });
    it("most permissive subscription wins", () => {
      const subs = [sub({ status: "canceled", accessUntil: d("2026-01-01T00:00:00Z") }), sub({ status: "active" })];
      expect(run({ modules: [m], subscriptions: subs }).get("mes")).toEqual({ state: "open" });
    });
    it("ignores subscriptions of non-monthly offerables", () => {
      expect(run({ modules: [m], subscriptions: [sub({ offerableId: "main" })] }).get("mes")).toEqual({
        state: "locked", offerableId: "sub",
      });
    });
    it("is hidden when releasedAt is future or null", () => {
      const r = run({
        modules: [mod("f", { kind: "monthly", releasedAt: d("2026-12-02T00:00:00Z") }), mod("n", { kind: "monthly" })],
        subscriptions: [sub({})],
      });
      expect(r.has("f")).toBe(false);
      expect(r.has("n")).toBe(false);
    });
  });
});

describe("DB: catalog and item access", () => {
  const ids = {} as Record<string, string>;
  beforeAll(async () => {
    t = await createTestDb();
    const db = t.db;
    await db.insert(s.user).values([
      { id: "u1", name: "U1", email: "u1@x.com" },
      { id: "u2", name: "U2", email: "u2@x.com" },
    ]);
    const [p] = await db.insert(s.products).values({ slug: "p", name: "P", theme: DEFAULT_THEME }).returning();
    const [main] = await db.insert(s.offerables).values({ productId: p!.id, slug: "main", name: "Main", kind: "main" }).returning();
    const [mods] = [
      await db.insert(s.modules).values([
        { productId: p!.id, slug: "b", position: 2, title: { "pt-BR": "B", es: "Bes" }, description: { "pt-BR": "db" }, kind: "standard" },
        { productId: p!.id, slug: "a", position: 1, title: { "pt-BR": "A" }, description: { "pt-BR": "da" }, kind: "standard" },
        { productId: p!.id, slug: "c", position: 3, title: { "pt-BR": "C" }, description: { "pt-BR": "dc" }, kind: "bonus", dripDays: 8 },
      ]).returning(),
    ];
    const by = Object.fromEntries(mods.map((m) => [m.slug, m.id]));
    Object.assign(ids, { p: p!.id, main: main!.id, a: by.a!, b: by.b!, c: by.c! });
    await db.insert(s.offerableModules).values([
      { offerableId: main!.id, moduleId: by.a! }, { offerableId: main!.id, moduleId: by.b! }, { offerableId: main!.id, moduleId: by.c! },
    ]);
    await db.insert(s.gatewayOffers).values([
      { gateway: "cakto", externalOfferId: "x-pt", offerableId: main!.id, locale: "pt-BR", checkoutUrl: "https://pay/pt" },
      { gateway: "cakto", externalOfferId: "x-es", offerableId: main!.id, locale: "es", checkoutUrl: "https://pay/es" },
    ]);
    const items = await db.insert(s.contentItems).values([
      { moduleId: by.a!, position: 2, type: "audio", title: { "pt-BR": "Audio" } },
      { moduleId: by.a!, position: 1, type: "pdf", title: { "pt-BR": "Guia" } },
      { moduleId: by.b!, position: 1, type: "pdf", title: { "pt-BR": "Outro" } },
      { moduleId: by.c!, position: 1, type: "pdf", title: { "pt-BR": "Bonus" } },
    ]).returning();
    const it = (m: string, pos: number) => items.find((i) => i.moduleId === m && i.position === pos)!.id;
    Object.assign(ids, { pdfA: it(by.a!, 1), audioA: it(by.a!, 2), pdfB: it(by.b!, 1), pdfC: it(by.c!, 1) });
    await db.insert(s.contentFiles).values([
      { itemId: ids.pdfA!, locale: "pt-BR", r2Key: "a-pt.pdf" },
      { itemId: ids.pdfB!, locale: "pt-BR", r2Key: "b-pt.pdf" },
      { itemId: ids.pdfB!, locale: "es", r2Key: "b-es.pdf" },
      { itemId: ids.pdfC!, locale: "pt-BR", r2Key: "c-pt.pdf" },
    ]);
    await db.insert(s.entitlements).values([
      { userId: "u1", offerableId: main!.id, source: "webhook", startedAt: d("2026-11-25T00:00:00Z"), transactionRef: "t1" },
    ]);
  });
  afterAll(() => t.close());

  it("orders modules and items, resolves state, hasFile per locale", async () => {
    const cat = await getMemberCatalog("u1", ids.p!, "pt-BR", NOW);
    expect(cat.map((m) => m.slug)).toEqual(["a", "b", "c"]);
    expect(cat.map((m) => m.access.state)).toEqual(["open", "open", "drip"]);
    expect(cat[0]!.items.map((i) => [i.type, i.hasFile])).toEqual([["pdf", true], ["audio", false]]);
    expect(cat[0]!.title).toBe("A");
    expect(cat[0]!.checkoutUrl).toBeNull();
    const es = await getMemberCatalog("u1", ids.p!, "es", NOW);
    expect(es[1]!.title).toBe("Bes");
    expect(es[0]!.title).toBeNull();
    expect(es[1]!.items[0]!.hasFile).toBe(true);
    expect(es[0]!.items[0]!.hasFile).toBe(false);
  });

  it("gives checkoutUrl in the user's locale for locked modules", async () => {
    const pt = await getMemberCatalog("u2", ids.p!, "pt-BR", NOW);
    expect(pt.map((m) => m.access)).toEqual(Array(3).fill({ state: "locked", offerableId: ids.main }));
    expect(pt[0]!.checkoutUrl).toBe("https://pay/pt");
    expect((await getMemberCatalog("u2", ids.p!, "es", NOW))[0]!.checkoutUrl).toBe("https://pay/es");
    expect((await getMemberCatalog("u2", ids.p!, "en", NOW))[0]!.checkoutUrl).toBeNull();
  });

  it("canAccessItem: open + file", async () => {
    expect(await canAccessItem("u1", ids.pdfA!, "pt-BR", NOW)).toEqual({ ok: true, r2Key: "a-pt.pdf", type: "pdf", moduleKind: "standard" });
  });
  it("canAccessItem: locked module", async () => {
    expect(await canAccessItem("u2", ids.pdfA!, "pt-BR", NOW)).toEqual({ ok: false });
  });
  it("canAccessItem: drip not yet, then open", async () => {
    expect(await canAccessItem("u1", ids.pdfC!, "pt-BR", NOW)).toEqual({ ok: false });
    expect(await canAccessItem("u1", ids.pdfC!, "pt-BR", d("2026-12-03T00:00:00Z"))).toEqual({ ok: true, r2Key: "c-pt.pdf", type: "pdf", moduleKind: "bonus" });
  });
  it("canAccessItem: no file in locale, no fallback", async () => {
    expect(await canAccessItem("u1", ids.pdfA!, "es", NOW)).toEqual({ ok: false });
    expect(await canAccessItem("u1", ids.audioA!, "pt-BR", NOW)).toEqual({ ok: false });
  });
  it("canAccessItem: unknown item", async () => {
    expect(await canAccessItem("u1", "00000000-0000-0000-0000-000000000000", "pt-BR", NOW)).toEqual({ ok: false });
  });
  it("canAccessItem: revoked entitlement never counts", async () => {
    await t.db.update(s.entitlements).set({ status: "revoked" }).where(eq(s.entitlements.userId, "u1"));
    expect(await canAccessItem("u1", ids.pdfA!, "pt-BR", NOW)).toEqual({ ok: false });
    const cat = await getMemberCatalog("u1", ids.p!, "pt-BR", NOW);
    expect(cat.every((m) => m.access.state === "locked")).toBe(true);
  });
});
