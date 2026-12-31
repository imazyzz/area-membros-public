import { readFileSync } from "node:fs";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { DEFAULT_THEME } from "@/theme/tokens";
import { createTestDb } from "./db";

let t: Awaited<ReturnType<typeof createTestDb>>;
const requestHeaders = { current: new Headers() };
// Fake R2: objects keyed by name; the first bytes decide what sniffUpload sees.
const objects = new Map<string, Uint8Array>();
const deleteR2 = vi.fn(async (key: string) => void objects.delete(key));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => requestHeaders.current, cookies: async () => ({}) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/db", () => ({ getDb: () => t.db }));
vi.mock("@/server/r2", async (orig) => ({
  ...(await orig<typeof import("@/server/r2")>()),
  signR2Put: async (key: string) => `https://r2.test/${key}?signed`,
  headR2: async (key: string) => (objects.has(key) ? { size: objects.get(key)!.length } : null),
  readR2Head: async (key: string, n: number) => objects.get(key)!.subarray(0, n),
  deleteR2,
}));
vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-with-at-least-32-characters!");
vi.stubEnv("BETTER_AUTH_URL", "https://membros.example.test");

const { getAuth } = await import("@/server/auth");
const content = await import("@/server/admin/content");
const items = await import("@/server/admin/items");
const banners = await import("@/server/admin/banners");
const popup = await import("@/server/admin/popup");
const { requestUpload } = await import("@/server/admin/uploads");

const PASSWORD = "senha-forte-de-teste-123";
const NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]);
const PDF = new TextEncoder().encode("%PDF-1.7 0000000");
let n = 0;
let productId: string;
let otherProductId: string;

async function signedIn(admin: boolean) {
  const id = `cat${++n}`;
  const email = `catalogo${n}@example.test`;
  await t.db.insert(s.user).values({ id, name: `C${n}`, email, ...(admin ? { role: "admin" } : {}) });
  const password = await (await getAuth().$context).password.hash(PASSWORD);
  await t.db.insert(s.account).values({ id: `cata${n}`, accountId: id, providerId: "credential", userId: id, password });
  const { headers } = await getAuth().api.signInEmail({ body: { email, password: PASSWORD }, returnHeaders: true });
  requestHeaders.current = new Headers({ cookie: (headers.get("set-cookie") ?? "").split(";")[0] ?? "" });
  // Turned on after sign-in: with 2FA on, sign-in would stop at the second factor.
  if (admin) await t.db.update(s.user).set({ twoFactorEnabled: true }).where(eq(s.user.id, id));
}

/** Simulates the browser PUT after requestUpload. */
async function uploaded(purpose: "cover" | "banner" | "popup" | "pdf" | "audio" | "xlsx", mime: string, bytes: Uint8Array, product = productId) {
  const ticket = await requestUpload({ productId: product, purpose, mime, size: bytes.length });
  if (!("ok" in ticket)) throw new Error(JSON.stringify(ticket));
  objects.set(ticket.key, bytes);
  return ticket.key;
}

const ok = (r: unknown) => {
  expect(r).toMatchObject({ ok: true });
  return (r as { id: string }).id;
};

beforeAll(async () => {
  t = await createTestDb();
  const rows = await t.db.insert(s.products).values([
    { slug: "produto-base", name: "Produto Base", theme: DEFAULT_THEME },
    { slug: "outro", name: "Outro", theme: DEFAULT_THEME },
  ]).returning();
  productId = rows[0]!.id;
  otherProductId = rows[1]!.id;
});
afterAll(() => t.close());
beforeEach(() => deleteR2.mockClear());

describe("admin only", () => {
  it("404s for a member and writes nothing", async () => {
    await signedIn(false);
    await expect(content.createSection({ productId, title: { "pt-BR": "X" } })).rejects.toMatchObject(NOT_FOUND);
    await expect(requestUpload({ productId, purpose: "cover", mime: "image/png", size: 10 })).rejects.toMatchObject(NOT_FOUND);
    expect(await t.db.select().from(s.sections)).toEqual([]);
  });
});

describe("catalog editing", () => {
  beforeAll(() => signedIn(true));

  it("creates, orders and deletes sections and modules", async () => {
    const a = ok(await content.createSection({ productId, title: { "pt-BR": "Comece por aqui" } }));
    const b = ok(await content.createSection({ productId, title: { "pt-BR": "Bônus", es: "" } }));
    expect(await content.createSection({ productId, title: { es: "Sin pt" } })).toEqual({ error: "invalid_input" });
    ok(await content.moveSection({ sectionId: b, dir: "up" }));
    const order = await t.db.select().from(s.sections).where(eq(s.sections.productId, productId)).orderBy(asc(s.sections.position));
    expect(order.map((r) => r.id)).toEqual([b, a]);
    expect(order[0]!.title).toEqual({ "pt-BR": "Bônus" });

    const m1 = ok(await content.createModule({ productId, sectionId: a, title: { "pt-BR": "M1" } }));
    const m2 = ok(await content.createModule({ productId, sectionId: a, title: { "pt-BR": "M2" } }));
    const loose = ok(await content.createModule({ productId, sectionId: null, title: { "pt-BR": "Solto" } }));
    ok(await content.moveModule({ moduleId: m2, dir: "up" }));
    const mods = await t.db.select().from(s.modules).where(eq(s.modules.sectionId, a)).orderBy(asc(s.modules.position));
    expect(mods.map((m) => m.id)).toEqual([m2, m1]);

    ok(await content.deleteSection({ sectionId: a }));
    const [after] = await t.db.select().from(s.modules).where(eq(s.modules.id, m1));
    expect(after!.sectionId).toBeNull();
    expect(loose).toBeTruthy();
  });

  it("links only offers and sections of the module's own product", async () => {
    const m = ok(await content.createModule({ productId, sectionId: null, title: { "pt-BR": "Pago" } }));
    const [mine] = await t.db.insert(s.offerables).values({ productId, slug: "main", name: "Main", kind: "main" }).returning();
    const [theirs] = await t.db.insert(s.offerables).values({ productId: otherProductId, slug: "main", name: "Outro", kind: "main" }).returning();
    const base = { moduleId: m, title: { "pt-BR": "Pago" }, description: {}, kind: "standard" as const, sectionId: null, releasedAt: null, dripDays: null };
    expect(await content.updateModule({ ...base, offerableIds: [theirs!.id] })).toEqual({ error: "catalog.notFound" });
    expect(await content.updateModule({ ...base, kind: "monthly", offerableIds: [] })).toEqual({ error: "catalog.releaseRequired" });
    ok(await content.updateModule({ ...base, dripDays: 7, offerableIds: [mine!.id] }));
    expect(await t.db.select().from(s.offerableModules).where(eq(s.offerableModules.moduleId, m))).toEqual([{ offerableId: mine!.id, moduleId: m }]);
  });

  it("accepts only verified uploads of the right product and type", async () => {
    const m = ok(await content.createModule({ productId, sectionId: null, title: { "pt-BR": "Capa" } }));
    expect(await requestUpload({ productId, purpose: "cover", mime: "image/gif", size: 10 })).toEqual({ error: "upload.badType" });
    expect(await requestUpload({ productId, purpose: "cover", mime: "image/png", size: 4_000_000 })).toEqual({ error: "upload.tooLarge" });

    const fake = await uploaded("cover", "image/png", PDF);
    expect(await content.setModuleCover({ moduleId: m, key: fake })).toEqual({ error: "upload.invalid" });
    expect(deleteR2).toHaveBeenCalledWith(fake);

    const foreign = await uploaded("cover", "image/png", PNG, otherProductId);
    expect(await content.setModuleCover({ moduleId: m, key: foreign })).toEqual({ error: "upload.invalid" });
    expect(await content.setModuleCover({ moduleId: m, key: "produto-base/brand/logo.png" })).toEqual({ error: "upload.invalid" });

    const good = await uploaded("cover", "image/png", PNG);
    ok(await content.setModuleCover({ moduleId: m, key: good }));
    expect((await t.db.select().from(s.modules).where(eq(s.modules.id, m)))[0]!.coverKey).toBe(good);
  });

  it("manages items, files and video links", async () => {
    const m = ok(await content.createModule({ productId, sectionId: null, title: { "pt-BR": "Aulas" } }));
    const pdf = ok(await items.createItem({ moduleId: m, type: "pdf", title: { "pt-BR": "Guia" } }));
    const video = ok(await items.createItem({ moduleId: m, type: "video", title: { "pt-BR": "Aula" } }));
    ok(await items.moveItem({ itemId: video, dir: "up" }));
    const order = await t.db.select().from(s.contentItems).where(eq(s.contentItems.moduleId, m)).orderBy(asc(s.contentItems.position));
    expect(order.map((i) => [i.id, i.position])).toEqual([[video, 1], [pdf, 2]]);

    ok(await items.setItemFile({ itemId: pdf, locale: "pt-BR", key: await uploaded("pdf", "application/pdf", PDF) }));
    expect(await items.setItemFile({ itemId: video, locale: "pt-BR", key: "x" })).toEqual({ error: "catalog.wrongType" });
    expect(await items.setItemVideo({ itemId: video, locale: "pt-BR", url: "https://evil.test/v" })).toEqual({ error: "catalog.badVideoUrl" });
    ok(await items.setItemVideo({ itemId: video, locale: "pt-BR", url: "https://youtu.be/dQw4w9WgXcQ" }));
    const [file] = await t.db.select().from(s.contentFiles).where(eq(s.contentFiles.itemId, video));
    expect(file).toMatchObject({ r2Key: null, videoUrl: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" });

    // Changing the type drops the old type's files.
    ok(await items.updateItem({ itemId: pdf, type: "audio", title: { "pt-BR": "Guia" } }));
    expect(await t.db.select().from(s.contentFiles).where(eq(s.contentFiles.itemId, pdf))).toEqual([]);
    ok(await items.deleteItem({ itemId: video }));
    expect(await t.db.select().from(s.contentItems).where(eq(s.contentItems.id, video))).toEqual([]);
  });

  it("saves https external links and rejects unsafe URLs and wrong item types", async () => {
    const m = ok(await content.createModule({ productId, sectionId: null, title: { "pt-BR": "Links" } }));
    const link = ok(await items.createItem({ moduleId: m, type: "link", title: { "pt-BR": "Abrir no Canva" } }));
    for (const url of ["", "javascript:alert(1)", "http://site.test"]) {
      expect(await items.setItemLink({ itemId: link, locale: "pt-BR", url })).toEqual({ error: "invalid_input" });
    }
    ok(await items.setItemLink({ itemId: link, locale: "pt-BR", url: "https://www.canva.com/folder/test" }));
    expect((await t.db.select().from(s.contentFiles).where(eq(s.contentFiles.itemId, link)))[0])
      .toMatchObject({ externalUrl: "https://www.canva.com/folder/test", r2Key: null, videoUrl: null });
    expect(await items.setItemVideo({ itemId: link, locale: "pt-BR", url: "https://youtu.be/dQw4w9WgXcQ" })).toEqual({ error: "catalog.wrongType" });
    ok(await items.updateItem({ itemId: link, type: "xlsx", title: { "pt-BR": "Planilha" } }));
    expect(await t.db.select().from(s.contentFiles).where(eq(s.contentFiles.itemId, link))).toEqual([]);
    expect(await items.setItemLink({ itemId: link, locale: "pt-BR", url: "https://site.test" })).toEqual({ error: "catalog.wrongType" });
  });

  it("accepts XLSX packages, rejects renamed files and enforces size and ownership", async () => {
    const m = ok(await content.createModule({ productId, sectionId: null, title: { "pt-BR": "Planilhas" } }));
    const sheet = ok(await items.createItem({ moduleId: m, type: "xlsx", title: { "pt-BR": "Custos" } }));
    const mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    const bytes = readFileSync(new URL("./fixtures/workbook.xlsx", import.meta.url));
    expect(await requestUpload({ productId, purpose: "xlsx", mime, size: 50_000_001 })).toEqual({ error: "upload.tooLarge" });
    const fake = await uploaded("xlsx", mime, PDF);
    expect(await items.setItemFile({ itemId: sheet, locale: "pt-BR", key: fake })).toEqual({ error: "upload.invalid" });
    expect(deleteR2).toHaveBeenCalledWith(fake);
    const foreign = await uploaded("xlsx", mime, bytes, otherProductId);
    expect(await items.setItemFile({ itemId: sheet, locale: "pt-BR", key: foreign })).toEqual({ error: "upload.invalid" });
    const key = await uploaded("xlsx", mime, bytes);
    ok(await items.setItemFile({ itemId: sheet, locale: "pt-BR", key }));
    expect((await t.db.select().from(s.contentFiles).where(eq(s.contentFiles.itemId, sheet)))[0])
      .toMatchObject({ r2Key: key, videoUrl: null, externalUrl: null });
  });

  it("creates and edits banners with https links only", async () => {
    const key = await uploaded("banner", "image/png", PNG);
    const base = { productId, imageKey: key, mobileImageKey: null, alt: { "pt-BR": "Promo" } };
    expect(await banners.createBanner({ ...base, href: "http://site.test" })).toEqual({ error: "invalid_input" });
    expect(await banners.createBanner({ ...base, href: "javascript:alert(1)" })).toEqual({ error: "invalid_input" });
    const id = ok(await banners.createBanner({ ...base, href: "https://site.test/oferta" }));
    ok(await banners.updateBanner({ bannerId: id, href: "", alt: { "pt-BR": "Promo" }, active: false }));
    const [row] = await t.db.select().from(s.banners).where(eq(s.banners.id, id));
    expect(row).toMatchObject({ href: null, active: false, imageKey: key, mobileImageKey: null });
    ok(await banners.deleteBanner({ bannerId: id }));
  });

  it("saves the pop-up, bumps its version and accepts only a verified image", async () => {
    const text = { productId, active: true, title: { "pt-BR": "Live hoje" }, body: { "pt-BR": "20h" }, ctaLabel: {} };
    expect(await popup.setPopupImage({ productId, imageKey: null })).toEqual({ error: "popup.saveFirst" });
    expect(await popup.savePopup({ ...text, href: "http://site.test" })).toEqual({ error: "invalid_input" });
    expect(await popup.savePopup({ ...text, title: {}, href: "" })).toEqual({ error: "admin.invalidInput" });
    ok(await popup.savePopup({ ...text, href: "https://site.test/live" }));
    const read = async () => (await t.db.select({ popup: s.products.popup }).from(s.products).where(eq(s.products.id, productId)))[0]!.popup!;
    const first = await read();
    expect(first).toMatchObject({ active: true, href: "https://site.test/live", imageKey: null, title: { "pt-BR": "Live hoje" } });
    expect(await popup.setPopupImage({ productId, imageKey: await uploaded("banner", "image/png", PNG) })).toEqual({ error: "upload.invalid" });
    const key = await uploaded("popup", "image/png", PNG);
    ok(await popup.setPopupImage({ productId, imageKey: key }));
    const second = await read();
    expect(second.imageKey).toBe(key);
    expect(second.version).toBeGreaterThanOrEqual(first.version);
    ok(await popup.savePopup({ ...text, active: false, href: "" }));
    expect(await read()).toMatchObject({ active: false, imageKey: key, href: null });
  });
});
