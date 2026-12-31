import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { mcpAssetUpload } from "@/db/schema/mcp-assets";
import { createTestDb } from "@/test/db";
import { DEFAULT_THEME } from "@/theme/tokens";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const objects = vi.hoisted(() => new Map<string, Uint8Array>());
vi.mock("@/server/r2", () => ({
  signR2Put: vi.fn(async () => "https://bucket.example.test/signed-put"),
  putR2Object: vi.fn(async (key: string, bytes: Uint8Array) => { objects.set(key, bytes); }),
  headR2: vi.fn(async (key: string) => objects.has(key) ? { size: objects.get(key)!.length } : null),
  readR2Head: vi.fn(async (key: string) => objects.get(key) ?? new Uint8Array()),
  deleteR2: vi.fn(async (key: string) => { objects.delete(key); }),
}));
vi.mock("@/server/mcp/config", () => ({ mcpOrigin: () => "https://admin.example.test" }));
let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("@/db", () => ({ getDb: () => t.db }));
const { requestMcpAssetUpload, getMcpAssetUpload, prepareMcpAssetUpload, attachMcpAsset, uploadMcpBrandAsset } = await import("@/server/mcp/assets");
const actor = { user: { id: "asset-admin" } };
const other = { user: { id: "other-admin" } };
let productId: string;
let outsiderId: string;
let itemId: string;
let audioId: string;
let outsiderItemId: string;
let sheetId: string;
const workbook = new Uint8Array(readFileSync(new URL("../../test/fixtures/workbook.xlsx", import.meta.url)));
const pdf = new TextEncoder().encode("%PDF-1.7");
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10]);

beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(s.user).values([actor, other].map(({ user }) => ({ id: user.id, name: "Admin", email: `${user.id}@example.test` })));
  const products = await t.db.insert(s.products).values([
    { slug: "assets", name: "Assets", theme: DEFAULT_THEME },
    { slug: "outsider", name: "Outsider", theme: DEFAULT_THEME },
  ]).returning();
  productId = products[0]!.id;
  outsiderId = products[1]!.id;
  const modules = await t.db.insert(s.modules).values([productId, outsiderId].map((productId) => ({
    productId, slug: "module", title: { "pt-BR": "Módulo" }, description: {}, position: 1, kind: "standard",
  }))).returning();
  const items = await t.db.insert(s.contentItems).values([
    { moduleId: modules[0]!.id, title: {}, type: "pdf", position: 1 },
    { moduleId: modules[0]!.id, title: {}, type: "audio", position: 2 },
    { moduleId: modules[1]!.id, title: {}, type: "pdf", position: 1 },
    { moduleId: modules[0]!.id, title: {}, type: "xlsx", position: 3 },
  ]).returning();
  [itemId, audioId, outsiderItemId, sheetId] = items.map((item) => item.id) as [string, string, string, string];
});
afterAll(() => t.close());
beforeEach(() => objects.clear());

async function request() {
  const result = await requestMcpAssetUpload({ productId, purpose: "pdf", mime: "application/pdf", size: pdf.length }, actor);
  if (!("ok" in result)) throw new Error(result.error);
  return result;
}

describe("MCP asset tickets", () => {
  it("status checks do not delete bytes with a read-only token", async () => {
    const ticket = await request();
    objects.set(ticket.key!, new TextEncoder().encode("invalid PDF"));
    expect(await getMcpAssetUpload({ ticketId: ticket.ticketId }, actor)).toMatchObject({ status: "pending" });
    expect(objects.has(ticket.key!)).toBe(true);
  });
  it("persists ownership, restricts status and never returns a signed URL from status", async () => {
    const ticket = await request();
    expect(ticket.uploadPage).toBe(`https://admin.example.test/admin/integracoes/uploads/${ticket.ticketId}`);
    const status = await getMcpAssetUpload({ ticketId: ticket.ticketId }, actor);
    expect(status).toMatchObject({ status: "pending", productId });
    expect(status).not.toHaveProperty("url");
    expect(await getMcpAssetUpload({ ticketId: ticket.ticketId }, other)).toEqual({ error: "upload.invalid" });
    expect(await prepareMcpAssetUpload({ ticketId: ticket.ticketId }, other)).toEqual({ error: "upload.invalid" });
    expect(await attachMcpAsset({ ticketId: ticket.ticketId, targetId: itemId }, other)).toEqual({ error: "upload.invalid" });
  });

  it("rejects expired tickets for signing, status and attachment", async () => {
    const ticket = await request();
    await t.db.update(mcpAssetUpload).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(mcpAssetUpload.id, ticket.ticketId));
    expect(await prepareMcpAssetUpload({ ticketId: ticket.ticketId }, actor)).toEqual({ error: "upload.invalid" });
    expect(await getMcpAssetUpload({ ticketId: ticket.ticketId }, actor)).toEqual({ error: "upload.invalid" });
    expect(await attachMcpAsset({ ticketId: ticket.ticketId, targetId: itemId }, actor)).toEqual({ error: "upload.invalid" });
  });

  it("rejects missing/invalid bytes, the wrong product and wrong item type without consuming the ticket", async () => {
    const ticket = await request();
    for (const targetId of [itemId, outsiderItemId, audioId]) {
      expect(await attachMcpAsset({ ticketId: ticket.ticketId, targetId }, actor)).toEqual({ error: "upload.invalid" });
    }
    objects.set(ticket.key!, png);
    expect(await attachMcpAsset({ ticketId: ticket.ticketId, targetId: itemId }, actor)).toEqual({ error: "upload.invalid" });
    const [row] = await t.db.select().from(mcpAssetUpload).where(eq(mcpAssetUpload.id, ticket.ticketId));
    expect(row?.completedAt).toBeNull();
    expect(objects.has(ticket.key!)).toBe(false);
  });

  it("uploads and attaches an Excel spreadsheet to an xlsx lesson only", async () => {
    const ticket = await requestMcpAssetUpload({ productId, purpose: "xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", size: workbook.length }, actor);
    if (!("ok" in ticket)) throw new Error(ticket.error);
    expect(ticket.key).toMatch(/^assets\/xlsx\/[0-9a-f-]{36}\.xlsx$/);
    objects.set(ticket.key!, workbook);
    expect(await getMcpAssetUpload({ ticketId: ticket.ticketId }, actor)).toMatchObject({ status: "uploaded" });
    expect(await attachMcpAsset({ ticketId: ticket.ticketId, targetId: itemId }, actor)).toEqual({ error: "upload.invalid" });
    expect(await attachMcpAsset({ ticketId: ticket.ticketId, targetId: sheetId }, actor)).toEqual({ ok: true });
    expect(await t.db.select({ r2Key: s.contentFiles.r2Key }).from(s.contentFiles).where(eq(s.contentFiles.itemId, sheetId)))
      .toEqual([{ r2Key: ticket.key }]);
  });

  it("verifies bytes before reporting uploaded and attaches a file to its own product", async () => {
    const ticket = await request();
    objects.set(ticket.key!, pdf);
    expect(await getMcpAssetUpload({ ticketId: ticket.ticketId }, actor)).toMatchObject({ status: "uploaded" });
    expect(await attachMcpAsset({ ticketId: ticket.ticketId, targetId: itemId }, actor)).toEqual({ ok: true });
    expect(await getMcpAssetUpload({ ticketId: ticket.ticketId }, actor)).toMatchObject({ status: "completed" });
    expect(await t.db.select().from(s.contentFiles).where(eq(s.contentFiles.itemId, itemId)))
      .toMatchObject([{ locale: "pt-BR", r2Key: ticket.key }]);
    expect(await attachMcpAsset({ ticketId: ticket.ticketId, targetId: itemId }, actor)).toEqual({ error: "upload.invalid" });
  });

  it("keeps branding on the authenticated file path and applies existing magic-byte validation", async () => {
    const ticket = await requestMcpAssetUpload({ productId, purpose: "logo", mime: "image/png", size: png.length }, actor);
    if (!("ok" in ticket)) throw new Error(ticket.error);
    expect(ticket).toMatchObject({ key: null, url: null });
    const data = new FormData();
    data.set("ticketId", ticket.ticketId);
    data.set("file", new File([pdf], "fake.png", { type: "image/png" }));
    expect(await uploadMcpBrandAsset(data, actor)).toMatchObject({ error: "product.badFileType" });
    expect(await uploadMcpBrandAsset(data, other)).toEqual({ error: "upload.invalid" });
    data.set("file", new File([png], "logo.png", { type: "image/png" }));
    expect(await uploadMcpBrandAsset(data, actor)).toEqual({ ok: true });
    expect(await getMcpAssetUpload({ ticketId: ticket.ticketId }, actor)).toMatchObject({ status: "completed" });
  });

  it("rejects invalid purposes, MIME, limits and missing products", async () => {
    expect(await requestMcpAssetUpload({ productId, purpose: "script", mime: "application/pdf", size: 8 }, actor)).toEqual({ error: "invalid_input" });
    expect(await requestMcpAssetUpload({ productId, purpose: "pdf", mime: "image/png", size: 8 }, actor)).toEqual({ error: "upload.badType" });
    expect(await requestMcpAssetUpload({ productId, purpose: "logo", mime: "image/png", size: 1_000_001 }, actor)).toEqual({ error: "product.fileTooLarge" });
    expect(await requestMcpAssetUpload({ productId: "00000000-0000-4000-8000-000000000000", purpose: "pdf", mime: "application/pdf", size: 8 }, actor)).toEqual({ error: "product.notFound" });
  });
});
