import { randomUUID } from "node:crypto";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { currentDatabase } from "@/db/context";
import * as s from "@/db/schema";
import { createTestDb } from "@/test/db";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({}) }));
let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("@/db", () => ({ getDb: () => currentDatabase() ?? t.db }));
vi.stubEnv("BETTER_AUTH_SECRET", "transport-test-secret-with-at-least-32-characters!");
vi.stubEnv("BETTER_AUTH_URL", "https://mcp.example.test");
vi.stubEnv("ADMIN_HOST", "");
const { createMcpServer } = await import("./server");
const { handleMcp } = await import("./handler");
const actor = { user: { id: "transport-admin" }, clientId: "transport-client", scopes: ["products:read", "products:write"] };
const settings = { slug: "transport-product", name: "Transport product", accent: "#FF4500",
  background: "#050505", surface: "#111111", text: "#f5f2f0", headingFont: "inter" };
const object = z.record(z.string(), z.unknown());

function client(scopes = actor.scopes) {
  const handler = createMcpHandler(() => createMcpServer({ ...actor, scopes }).server, { legacy: "stateless" });
  let sequence = 0;
  async function rpc(method: string, params?: Record<string, unknown>) {
    const response = await handler.fetch(new Request("https://mcp.example.test/api/mcp", {
      method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++sequence, method, ...(params ? { params } : {}) }),
    }));
    const body = await response.text();
    expect(response.status, body).toBe(200);
    const payload = response.headers.get("content-type")?.includes("text/event-stream")
      ? body.split("\n").filter((line) => line.startsWith("data: ") && line.slice(6).trim()).at(-1)?.slice(6)
      : body;
    if (!payload) throw new Error("Missing JSON-RPC response");
    const envelope = object.parse(JSON.parse(payload));
    expect(envelope.error, payload).toBeUndefined();
    return object.parse(envelope.result);
  }
  async function call(name: string, args: Record<string, unknown>) {
    return rpc("tools/call", { name, arguments: args });
  }
  async function read(name: string, args: Record<string, unknown>) {
    return object.parse((await call(name, args)).structuredContent);
  }
  async function write(name: string, input: Record<string, unknown>, expectedRevision?: number, requestId = randomUUID()) {
    return read(name, { requestId, expectedRevision, input });
  }
  return { rpc, call, read, write };
}
function stringId(value: unknown) { return z.uuid().parse(value); }
async function revision(c: ReturnType<typeof client>, productId: string) {
  const result = await c.read("get_product", { productId, section: "product" });
  return z.number().int().positive().parse(object.parse(result.product).revision);
}

beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(s.user).values({ id: actor.user.id, email: "transport@example.test", name: "Transport admin", role: "admin", twoFactorEnabled: true });
});
afterAll(() => t.close());

describe("real SDK stateless MCP transport", () => {
  it("initializes and advertises JSON Schemas for transformed operation inputs", async () => {
    const c = client();
    expect(await c.rpc("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } }))
      .toMatchObject({ serverInfo: { name: "area-membros" }, capabilities: { tools: expect.any(Object) } });
    const listed = await c.rpc("tools/list");
    const tools = z.array(z.object({ name: z.string(), inputSchema: object })).parse(listed.tools);
    expect(tools.length).toBeGreaterThan(20);
    for (const name of ["create_product", "update_product", "create_section", "save_popup", "update_item"]) {
      const schema = tools.find((tool) => tool.name === name)?.inputSchema;
      expect(schema).toMatchObject({ type: "object", required: expect.arrayContaining(["requestId", "input"]) });
      expect(object.parse(schema?.properties)).toHaveProperty("input");
    }
  });

  it("persists product, content, video and theme through actual HTTP tools/call", async () => {
    const c = client();
    const created = await c.write("create_product", settings);
    expect(created).toMatchObject({ ok: true });
    const productId = stringId(created.id);
    const section = await c.write("create_section", { productId, title: { "pt-BR": " Seção ", es: "" } }, await revision(c, productId));
    expect(section).toMatchObject({ ok: true });
    const sectionId = stringId(section.id);
    const moduleInput = { productId, sectionId, title: { "pt-BR": "Módulo" } };
    const requestId = randomUUID();
    const before = await revision(c, productId);
    const createdModule = await c.write("create_module", moduleInput, before, requestId);
    expect(createdModule).toMatchObject({ ok: true });
    const moduleId = stringId(createdModule.id);
    expect(await c.write("create_module", moduleInput, before, requestId)).toMatchObject({ id: moduleId, replayed: true });
    expect(await t.db.select({ id: s.modules.id }).from(s.modules).where(eq(s.modules.productId, productId))).toHaveLength(1);
    const item = await c.write("create_item", { moduleId, type: "video", title: { "pt-BR": "Aula" } }, await revision(c, productId));
    const itemId = stringId(item.id);
    expect(await c.write("set_item_video", { itemId, locale: "pt-BR", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }, await revision(c, productId)))
      .toMatchObject({ ok: true });
    const link = stringId((await c.write("create_item", { moduleId, type: "link", title: { "pt-BR": "Link" } }, await revision(c, productId))).id);
    expect(await c.call("set_item_link", { requestId: randomUUID(), expectedRevision: await revision(c, productId), input: { itemId: link, locale: "pt-BR", url: "http://insecure.example.test" } }))
      .toMatchObject({ isError: true });
    expect(await c.write("set_item_link", { itemId: link, locale: "pt-BR", url: "https://example.test/material" }, await revision(c, productId)))
      .toMatchObject({ ok: true });
    expect(await c.read("get_product", { productId, section: "items" })).toMatchObject({
      entries: expect.arrayContaining([expect.objectContaining({ id: link, files: [expect.objectContaining({ externalUrl: "https://example.test/material" })] })]),
    });
    expect(await c.write("update_product", { ...settings, productId, hosts: [], emailFrom: "", replyTo: "", accent: "#00AAFF" }, await revision(c, productId)))
      .toMatchObject({ ok: true });
    expect(await c.read("get_product", { productId, section: "items" })).toMatchObject({
      entries: expect.arrayContaining([expect.objectContaining({ id: itemId, files: [expect.objectContaining({ locale: "pt-BR", videoUrl: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" })] })]),
    });
    const [stored] = await t.db.select({ theme: s.products.theme }).from(s.products).where(eq(s.products.id, productId));
    expect(stored!.theme.accent).toBe("#00aaff");
    const [storedSection] = await t.db.select({ title: s.sections.title }).from(s.sections).where(eq(s.sections.id, sectionId));
    expect(storedSection!.title).toEqual({ "pt-BR": "Seção" });
    const audit = await t.db.select({ details: s.auditLog.details }).from(s.auditLog).where(eq(s.auditLog.actorId, actor.user.id));
    expect(audit.length).toBeGreaterThanOrEqual(6);
    audit.forEach((entry) => expect(entry.details).toMatchObject({ mcpClientId: actor.clientId }));
  });

  it("rejects missing write scope and missing or stale revision without mutating", async () => {
    const c = client();
    const productId = stringId((await c.write("create_product", { ...settings, slug: "scope-product" })).id);
    const input = { productId, title: { "pt-BR": "Section" } };
    expect(await client(["products:read"]).write("create_section", input, await revision(c, productId)))
      .toMatchObject({ error: "insufficient_scope" });
    expect(await c.write("create_section", input)).toMatchObject({ error: "revision_required" });
    const stale = await revision(c, productId);
    expect(await c.write("create_section", input, stale)).toMatchObject({ ok: true });
    expect(await c.write("create_section", input, stale)).toMatchObject({ error: "conflict" });
    expect(await t.db.select({ id: s.sections.id }).from(s.sections).where(eq(s.sections.productId, productId))).toHaveLength(1);
  });

  it("preserves file links when a lesson type changes without explicit confirmation", async () => {
    const c = client();
    const productId = stringId((await c.write("create_product", { ...settings, slug: "confirmation-product" })).id);
    const moduleId = stringId((await c.write("create_module", { productId, sectionId: null, title: { "pt-BR": "Módulo" } }, await revision(c, productId))).id);
    const itemId = stringId((await c.write("create_item", { moduleId, type: "video", title: { "pt-BR": "Vídeo" } }, await revision(c, productId))).id);
    expect(await c.write("set_item_video", { itemId, locale: "pt-BR", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }, await revision(c, productId)))
      .toMatchObject({ ok: true });
    expect(await c.write("update_item", { itemId, type: "pdf", title: { "pt-BR": "PDF" } }, await revision(c, productId)))
      .toMatchObject({ error: "catalog.confirmFileRemoval" });
    expect(await t.db.select({ type: s.contentItems.type }).from(s.contentItems).where(eq(s.contentItems.id, itemId))).toEqual([{ type: "video" }]);
    expect(await t.db.select({ url: s.contentFiles.videoUrl }).from(s.contentFiles).where(eq(s.contentFiles.itemId, itemId)))
      .toEqual([{ url: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" }]);
  });
});

it("protects canonical HTTP origin and challenges anonymous clients", async () => {
  expect((await handleMcp(new Request("https://other.example.test/api/mcp"))).status).toBe(404);
  expect((await handleMcp(new Request("https://mcp.example.test/api/mcp", { headers: { origin: "https://evil.example.test" } }))).status).toBe(403);
  const anonymous = await handleMcp(new Request("https://mcp.example.test/api/mcp"));
  expect(anonymous.status).toBe(401);
  expect(anonymous.headers.get("www-authenticate")).toContain("oauth-protected-resource");
});
