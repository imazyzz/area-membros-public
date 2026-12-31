import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { createTestDb } from "@/test/db";
import { DEFAULT_THEME } from "@/theme/tokens";

vi.mock("server-only", () => ({}));
let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("@/db", () => ({ getDb: () => t.db }));
const { listMcpProducts, getMcpProduct, validateMcpProduct } = await import("./catalog-read");
const id = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, "0")}`;
const a = id(1), b = id(2), absent = id(999);
beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(s.products).values([
    { id: a, slug: "a", name: "A", theme: DEFAULT_THEME },
    { id: b, slug: "b", name: "B", theme: DEFAULT_THEME, hosts: ["b.example.test"], emailFrom: "B <b@example.test>" },
  ]);
  await t.db.insert(s.sections).values([
    { id: id(11), productId: a, title: { "pt-BR": "A" }, position: 1 },
    { id: id(12), productId: b, title: { "pt-BR": "B" }, position: 1 },
  ]);
  await t.db.insert(s.offerables).values([
    { id: id(21), productId: a, slug: "a", name: "A", kind: "main" },
    { id: id(22), productId: b, slug: "b", name: "B", kind: "main" },
  ]);
  await t.db.insert(s.modules).values([
    { id: id(31), productId: a, slug: "a", title: { "pt-BR": "A" }, description: {}, position: 1, kind: "monthly" },
    { id: id(32), productId: b, slug: "b", title: { "pt-BR": "B" }, description: {}, position: 1, kind: "standard" },
    { id: id(33), productId: a, slug: "a2", title: { "pt-BR": "A2" }, description: {}, position: 2, kind: "standard" },
  ]);
  // Existing corrupt links must not count as access configured for another product.
  await t.db.insert(s.offerableModules).values([
    { moduleId: id(31), offerableId: id(22) }, { moduleId: id(32), offerableId: id(22) },
    { moduleId: id(33), offerableId: id(21) },
  ]);
  await t.db.insert(s.contentItems).values([
    { id: id(41), moduleId: id(31), position: 1, type: "pdf", title: { "pt-BR": "PDF", es: "PDF" } },
    { id: id(42), moduleId: id(32), position: 1, type: "video", title: { "pt-BR": "Vídeo" } },
    { id: id(43), moduleId: id(33), position: 1, type: "video", title: { "pt-BR": "Vídeo" } },
  ]);
  await t.db.insert(s.contentFiles).values([
    { itemId: id(41), locale: "pt-BR", r2Key: "a/pdf/lesson.pdf" },
    { itemId: id(42), locale: "pt-BR", videoUrl: "https://www.youtube.com/embed/other" },
    { itemId: id(43), locale: "pt-BR", r2Key: "a/pdf/wrong-type.pdf" },
  ]);
  await t.db.insert(s.gatewayOffers).values({
    offerableId: id(22), externalOfferId: "other", gateway: "cakto", locale: "pt-BR", checkoutUrl: "https://pay.example.test/b",
  });
  await t.db.insert(s.banners).values([
    { id: id(51), productId: a, position: 1, imageKey: "a/banner.png", alt: { "pt-BR": "A" } },
    { id: id(52), productId: b, position: 1, imageKey: "b/banner.png", alt: { "pt-BR": "B" } },
  ]);
});
afterAll(() => t.close());

describe("MCP catalog reads", () => {
  it("uses stable product cursors and a safe projection", async () => {
    const first = await listMcpProducts({ limit: 1 });
    expect(first).toMatchObject({ products: [{ id: a }], nextCursor: a });
    expect(await listMcpProducts({ limit: 1, cursor: a })).toMatchObject({ products: [{ id: b }], nextCursor: null });
    if (!("products" in first)) throw new Error("Expected products");
    expect(Object.keys(first.products[0]!).sort()).toEqual(["emailFrom", "hosts", "id", "name", "replyTo", "revision", "slug", "theme"].sort());
  });

  it.each([{}, { limit: 0 }, { limit: 101 }, { limit: 1.5 }, { cursor: "broken" }, { secret: true }])("validates list input %j", async (input) => {
    const result = await listMcpProducts(input);
    if (!Object.keys(input).length) expect(result).toHaveProperty("products");
    else expect(result).toEqual({ error: "invalid_input" });
  });

  it.each(["product", "sections", "modules", "items", "offerables", "banners", "popup"])("returns a stable error for absent %s", async (section) => {
    expect(await getMcpProduct({ productId: absent, section })).toEqual({ error: "catalog.notFound" });
  });

  it.each([["sections", id(11)], ["modules", id(31)], ["offerables", id(21)], ["banners", id(51)]])("scopes %s to the product", async (section, expectedId) => {
    const result = await getMcpProduct({ productId: a, section, limit: 1 });
    expect(result).toMatchObject({ entries: [{ id: expectedId }] });
    expect(JSON.stringify(result)).not.toContain(id(22));
  });

  it("paginates items through product-owned modules and returns only their files", async () => {
    const first = await getMcpProduct({ productId: a, section: "items", limit: 1 });
    expect(first).toMatchObject({ entries: [{ id: id(41), files: [{ r2Key: "a/pdf/lesson.pdf" }] }], nextCursor: id(41) });
    const next = await getMcpProduct({ productId: a, section: "items", limit: 1, cursor: id(41) });
    expect(next).toMatchObject({ entries: [{ id: id(43) }], nextCursor: null });
    expect(JSON.stringify([first, next])).not.toContain("youtube");
  });

  it("reports local gaps per locale without counting cross-product module links", async () => {
    expect(await validateMcpProduct({ productId: a })).toMatchObject({
      configured: false, truncated: false,
      issues: expect.arrayContaining([
        { code: "missing_hosts", field: "hosts" },
        { code: "missing_email_from", field: "emailFrom" },
        { code: "module_without_offerable", field: "offerableIds", id: id(31) },
        { code: "monthly_without_release", field: "releasedAt", id: id(31) },
        { code: "missing_gateway_link", field: "gatewayOffers", id: id(21) },
        { code: "missing_file", field: "files", id: id(41), locale: "es" },
        { code: "missing_file", field: "files", id: id(43), locale: "pt-BR" },
      ]),
    });
    expect(await validateMcpProduct({ productId: b })).toMatchObject({
      configured: true, issues: [], truncated: false,
      unverified: ["dns", "smtp", "external_gateway", "stored_objects", "video_availability"],
    });
  });

  it("reports invalid theme configuration", async () => {
    const productId = id(80);
    await t.db.insert(s.products).values({ id: productId, slug: "invalid-theme", name: "Invalid", theme: {
      ...DEFAULT_THEME, text: DEFAULT_THEME.background,
    } });
    expect(await validateMcpProduct({ productId })).toMatchObject({
      configured: false,
      issues: expect.arrayContaining([{ code: "invalid_theme", field: "text/background contrast must be at least 4.5" }]),
    });
  });

  it("bounds validation scans and explicitly reports incomplete coverage", async () => {
    const productId = id(81);
    await t.db.insert(s.products).values({ id: productId, slug: "large", name: "Large", theme: DEFAULT_THEME });
    await t.db.insert(s.modules).values(Array.from({ length: 1001 }, (_, n) => ({
      id: id(1000 + n), productId, slug: `module-${n}`, title: { "pt-BR": "Módulo" },
      description: {}, position: n + 1, kind: "standard",
    })));
    const result = await validateMcpProduct({ productId });
    expect(result).toMatchObject({ configured: false, truncated: true, checked: { modules: 1000, items: 0, offerables: 0 } });
    if (!("issues" in result)) throw new Error("Expected validation report");
    expect(result.issues.filter((issue) => issue.code === "module_without_offerable")).toHaveLength(1000);
  });

  it("rejects invalid detail/validation inputs and missing products", async () => {
    expect(await getMcpProduct({ productId: a, section: "users" })).toEqual({ error: "invalid_input" });
    expect(await getMcpProduct({ productId: a, section: "product", adminId: "spoof" })).toEqual({ error: "invalid_input" });
    expect(await validateMcpProduct({ productId: "bad" })).toEqual({ error: "invalid_input" });
    expect(await validateMcpProduct({ productId: absent })).toEqual({ error: "catalog.notFound" });
  });
});
