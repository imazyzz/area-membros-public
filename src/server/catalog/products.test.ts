import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import * as auditModule from "@/server/admin/audit";
import { createTestDb } from "@/test/db";

vi.mock("server-only", () => ({}));
let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("@/db", () => ({ getDb: () => t.db }));
const { createCatalogProduct } = await import("./products");
const input = {
  slug: "novo-produto", name: "Novo produto", accent: "#FF4500",
  background: "#050505", surface: "#111111", text: "#f5f2f0", headingFont: "inter",
};

beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(s.user).values({ id: "catalog-admin", name: "Admin", email: "catalog@example.test", role: "admin" });
});
afterAll(() => t.close());

describe("createCatalogProduct", () => {
  it("creates without hosts or inherited assets and commits the actor's audit", async () => {
    const result = await createCatalogProduct(input, "catalog-admin");
    expect(result).toMatchObject({ ok: true, id: expect.any(String) });
    if (!("id" in result) || typeof result.id !== "string") throw new Error("Creation failed");
    const [product] = await t.db.select().from(s.products).where(eq(s.products.id, result.id));
    expect(product).toMatchObject({
      slug: input.slug, name: input.name, hosts: [], emailFrom: null, replyTo: null,
      theme: { accent: "#ff4500", logoKey: "", faviconKey: "", headingFont: "inter" },
    });
    const [audit] = await t.db.select().from(s.auditLog).where(eq(s.auditLog.action, "create_product"));
    expect(audit).toMatchObject({ actorId: "catalog-admin", details: { productId: result.id } });
  });

  it("refuses duplicate slugs without duplicating audit rows, including concurrent calls", async () => {
    const results = await Promise.all([
      createCatalogProduct({ ...input, slug: "concorrente" }, "catalog-admin"),
      createCatalogProduct({ ...input, slug: "concorrente" }, "catalog-admin"),
    ]);
    expect(results.filter((r) => "ok" in r)).toHaveLength(1);
    expect(results).toContainEqual({ error: "product.slugTaken" });
    expect(await t.db.select().from(s.products).where(eq(s.products.slug, "concorrente"))).toHaveLength(1);
    expect(await t.db.select().from(s.auditLog).where(eq(s.auditLog.action, "create_product"))).toHaveLength(2);
  });

  it.each(["", "../admin", "com espaco", "Maiuscula", "-inicio", "fim-", "x".repeat(81)])("refuses invalid slug %s", async (slug) => {
    expect(await createCatalogProduct({ ...input, slug }, "catalog-admin")).toEqual({ error: "invalid_input" });
  });

  it("refuses missing fields, invalid colors, fonts and unexpected fields", async () => {
    for (const raw of [null, {}, { ...input, accent: "red" }, { ...input, headingFont: "unknown" }, { ...input, hosts: ["example.com"] }]) {
      expect(await createCatalogProduct(raw, "catalog-admin")).toEqual({ error: "invalid_input" });
    }
  });

  it("refuses unreadable colors without creating a product", async () => {
    expect(await createCatalogProduct({ ...input, slug: "ilegivel", text: input.background }, "catalog-admin"))
      .toEqual({ error: "product.themeInvalid" });
    expect(await t.db.select().from(s.products).where(eq(s.products.slug, "ilegivel"))).toEqual([]);
  });

  it("rolls back the product if audit cannot be written", async () => {
    const audit = vi.spyOn(auditModule, "audit").mockRejectedValueOnce(new Error("Audit unavailable"));
    try {
      await expect(createCatalogProduct({ ...input, slug: "rollback" }, "catalog-admin")).rejects.toThrow("Audit unavailable");
      expect(await t.db.select().from(s.products).where(eq(s.products.slug, "rollback"))).toEqual([]);
    } finally {
      audit.mockRestore();
    }
  });
});
