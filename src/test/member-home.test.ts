import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { DEFAULT_THEME } from "@/theme/tokens";
import { createTestDb } from "./db";

let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ getDb: () => t.db }));
vi.mock("@/server/r2", () => ({ signR2Get: async (key: string) => `https://signed.test/${key}` }));

const { getMemberCatalog } = await import("@/server/access");
const { getHomePopup, getMemberHome, searchCatalog } = await import("@/server/catalog-home");

const ids = {} as Record<string, string>;
const now = new Date("2026-11-05T12:00:00Z");

beforeAll(async () => {
  t = await createTestDb();
  const [p] = await t.db.insert(s.products).values({ slug: "p", name: "P", theme: DEFAULT_THEME }).returning();
  ids.p = p!.id;
  const [main] = await t.db.insert(s.offerables).values({ productId: p!.id, slug: "main", name: "Main", kind: "main" }).returning();
  const [upsell] = await t.db.insert(s.offerables).values({ productId: p!.id, slug: "up", name: "Up", kind: "upsell" }).returning();
  const [start] = await t.db.insert(s.sections).values({ productId: p!.id, position: 1, title: { "pt-BR": "Comece por aqui" } }).returning();
  const mods = await t.db.insert(s.modules).values([
    { productId: p!.id, slug: "open", position: 1, title: { "pt-BR": "Boas-vindas" }, description: {}, kind: "standard", sectionId: start!.id, coverKey: "c/open.png" },
    { productId: p!.id, slug: "locked", position: 2, title: { "pt-BR": "Mentoria" }, description: {}, kind: "standard", sectionId: start!.id, coverKey: "c/locked.png" },
    { productId: p!.id, slug: "loose", position: 3, title: { "pt-BR": "Extra" }, description: {}, kind: "standard" },
    { productId: p!.id, slug: "bonus", position: 4, title: { "pt-BR": "Bônus" }, description: {}, kind: "bonus", dripDays: 3650 },
  ]).returning();
  [ids.open, ids.locked, ids.loose, ids.bonus] = mods.map((m) => m.id);
  await t.db.insert(s.offerableModules).values([
    { offerableId: main!.id, moduleId: ids.open! },
    { offerableId: upsell!.id, moduleId: ids.locked! },
    { offerableId: main!.id, moduleId: ids.loose! },
    { offerableId: main!.id, moduleId: ids.bonus! },
  ]);
  const items = await t.db.insert(s.contentItems).values([
    { moduleId: ids.open!, position: 1, type: "video", title: { "pt-BR": "Aula de abertura" } },
    { moduleId: ids.open!, position: 2, type: "pdf", title: { "pt-BR": "Guia" } },
    { moduleId: ids.open!, position: 3, type: "audio", title: { "pt-BR": "Sem arquivo" } },
    { moduleId: ids.locked!, position: 1, type: "video", title: { "pt-BR": "Aula fechada" } },
  ]).returning();
  [ids.video, ids.pdf, , ids.lockedVideo] = items.map((i) => i.id);
  await t.db.insert(s.contentFiles).values([
    { itemId: ids.video!, locale: "pt-BR", videoUrl: "https://www.youtube-nocookie.com/embed/aaaaaaaaaaa" },
    { itemId: ids.pdf!, locale: "pt-BR", r2Key: "guia.pdf" },
    { itemId: ids.lockedVideo!, locale: "pt-BR", videoUrl: "https://www.youtube-nocookie.com/embed/bbbbbbbbbbb" },
  ]);
  await t.db.insert(s.user).values({ id: "m1", name: "M", email: "m1@example.test" });
  await t.db.insert(s.entitlements).values({ userId: "m1", offerableId: main!.id, source: "webhook", startedAt: now, transactionRef: "t1" });
  await t.db.insert(s.progress).values({ userId: "m1", itemId: ids.pdf!, completed: true });
});
afterAll(() => t.close());

describe("member catalog", () => {
  it("exposes video URLs only for open modules and counts progress over available items", async () => {
    const catalog = await getMemberCatalog("m1", ids.p!, "pt-BR", now);
    const open = catalog.find((m) => m.id === ids.open)!;
    const locked = catalog.find((m) => m.id === ids.locked)!;
    expect(open.items.find((i) => i.id === ids.video)?.videoUrl).toBe("https://www.youtube-nocookie.com/embed/aaaaaaaaaaa");
    expect(open.progress).toEqual({ done: 1, total: 2 });
    expect(locked.access.state).toBe("locked");
    expect(locked.items.every((i) => i.videoUrl === null)).toBe(true);
  });

  it("exposes external links only after access and drip release, in the member locale", async () => {
    const rows = await t.db.insert(s.contentItems).values([
      { moduleId: ids.open!, position: 4, type: "link", title: { "pt-BR": "Canva" } },
      { moduleId: ids.locked!, position: 2, type: "link", title: { "pt-BR": "Restrito" } },
      { moduleId: ids.bonus!, position: 1, type: "link", title: { "pt-BR": "Bônus" } },
    ]).returning();
    await t.db.insert(s.contentFiles).values(rows.map((r) => ({ itemId: r.id, locale: "pt-BR", externalUrl: "https://canva.com/test" })));
    const catalog = await getMemberCatalog("m1", ids.p!, "pt-BR", now);
    expect(catalog.find((m) => m.id === ids.open)!.items.find((i) => i.id === rows[0]!.id))
      .toMatchObject({ hasFile: true, externalUrl: "https://canva.com/test" });
    for (const id of [ids.locked, ids.bonus]) {
      expect(catalog.find((m) => m.id === id)!.items.every((i) => i.externalUrl === null)).toBe(true);
    }
    const translated = await getMemberCatalog("m1", ids.p!, "es", now);
    expect(translated.flatMap((m) => m.items).every((i) => i.externalUrl === null)).toBe(true);
  });

  it("groups by section, signs locked covers too and filters to available", async () => {
    const home = await getMemberHome("m1", ids.p!, "pt-BR", false);
    expect(home.sections.map((sec) => [sec.title, sec.modules.map((m) => m.slug)])).toEqual([
      ["Comece por aqui", ["open", "locked"]],
      [null, ["loose", "bonus"]],
    ]);
    expect(home.sections[0]!.modules[1]!.coverUrl).toBe("https://signed.test/c/locked.png");
    const available = await getMemberHome("m1", ids.p!, "pt-BR", true);
    expect(available.sections.flatMap((sec) => sec.modules.map((m) => m.slug))).toEqual(["open", "loose"]);
  });

  it("lists drip bonuses still to open, even with the available filter", async () => {
    const home = await getMemberHome("m1", ids.p!, "pt-BR", true);
    expect(home.upcoming.map((m) => [m.id, m.title])).toEqual([[ids.bonus, "Bônus"]]);
    expect(home.upcoming[0]!.opensAt.getTime()).toBe(now.getTime() + 3650 * 86_400_000);
  });

  it("shows the pop-up only when active and written in the member's locale", async () => {
    const base = { active: true, title: { "pt-BR": "Live" }, body: {}, ctaLabel: {}, href: null, imageKey: "p/x.png", version: 3 };
    expect(await getHomePopup(base, "pt-BR")).toEqual({
      version: 3, title: "Live", body: null, ctaLabel: null, href: null, imageUrl: "https://signed.test/p/x.png",
    });
    expect(await getHomePopup({ ...base, active: false }, "pt-BR")).toBeNull();
    expect(await getHomePopup(base, "es")).toBeNull();
    expect(await getHomePopup(null, "pt-BR")).toBeNull();
  });

  it("searches titles without accents and hides items of locked modules", async () => {
    const catalog = await getMemberCatalog("m1", ids.p!, "pt-BR", now);
    expect(searchCatalog(catalog, "BOAS-VÍNDAS").modules.map((m) => m.slug)).toEqual(["open"]);
    expect(searchCatalog(catalog, "aula").items.map((i) => i.id)).toEqual([ids.video]);
    expect(searchCatalog(catalog, "  ")).toEqual({ modules: [], items: [] });
  });
});
