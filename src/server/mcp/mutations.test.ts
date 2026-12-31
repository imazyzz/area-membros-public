import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import { currentDatabase, currentMcpClient, type DatabaseExecutor } from "@/db/context";
import * as s from "@/db/schema";
import { audit } from "@/server/admin/audit";
import { DEFAULT_THEME } from "@/theme/tokens";
import { createTestDb } from "@/test/db";
import { executeMcpMutation } from "./mutations";

let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ getDb: () => currentDatabase() ?? t.db as unknown as DatabaseExecutor }));
const actor = { user: { id: "mutation-admin" }, clientId: "mutation-client" };

beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(s.user).values({ id: actor.user.id, name: "Admin", email: "mutations@example.test", role: "admin" });
});
afterAll(() => t.close());

async function product() {
  const [row] = await t.db.insert(s.products).values({ slug: randomUUID(), name: "Before", theme: DEFAULT_THEME }).returning();
  return row!;
}
const request = (productId: string | null, extra = {}) => ({
  actor, tool: "catalog.update", requestId: randomUUID(), expectedRevision: 1, input: { name: "After" }, productId, ...extra,
});
const revision = async (id: string) => (await t.db.select({ value: s.products.revision }).from(s.products).where(eq(s.products.id, id)))[0]!.value;

async function nestedUpdate(productId: string) {
  return getDb().transaction(async (tx) => {
    await tx.update(s.products).set({ name: "After" }).where(eq(s.products.id, productId));
    await audit(actor.user.id, "mcp_nested_update", null, { productId });
    return { ok: true, productId };
  });
}

describe("atomic MCP mutations", () => {
  it("replays before resolving a parent that was later deleted", async () => {
    const p = await product();
    const resolve = vi.fn(async () => p.id as string | null);
    const call = { ...request(p.id), productId: resolve };
    const first = await executeMcpMutation(call, () => nestedUpdate(p.id));
    await t.db.delete(s.products).where(eq(s.products.id, p.id));
    resolve.mockResolvedValue(null);
    expect(await executeMcpMutation(call, async () => { throw new Error("Must not execute twice"); }))
      .toEqual({ ...first, replayed: true });
    expect(resolve).toHaveBeenCalledTimes(1);
  });
  it("shares the transaction with service getDb, nested savepoints and client audit", async () => {
    const row = await product();
    const result = await executeMcpMutation(request(row.id), () => nestedUpdate(row.id));
    expect(result).toEqual({ data: { ok: true, productId: row.id }, revision: 2 });
    expect(currentDatabase()).toBeUndefined();
    expect(currentMcpClient()).toBeUndefined();
    const logs = await t.db.select().from(s.auditLog).where(eq(s.auditLog.action, "mcp_nested_update"));
    expect(logs.at(-1)?.details).toEqual({ productId: row.id, mcpClientId: actor.clientId });
  });

  it("replays canonical requests exactly and rejects changed input, product or expected revision", async () => {
    const row = await product();
    const args = request(row.id, { input: { name: "After", nested: { z: 2, a: [1, 2] } } });
    const first = await executeMcpMutation(args, () => nestedUpdate(row.id));
    const never = vi.fn(async () => ({ ok: true }));
    expect(await executeMcpMutation({ ...args, input: { nested: { a: [1, 2], z: 2 }, name: "After" } }, never))
      .toEqual({ ...first, replayed: true });
    for (const changes of [{ input: { name: "Different" } }, { productId: null }, { expectedRevision: 99 }]) {
      expect(await executeMcpMutation({ ...args, ...changes }, never)).toEqual({ error: "request_conflict" });
    }
    expect(never).not.toHaveBeenCalled();
    expect(await revision(row.id)).toBe(2);
  });

  it("rolls back writes, revision, audit and receipt when a service returns a business error", async () => {
    const row = await product();
    const args = request(row.id);
    const failed = await executeMcpMutation(args, async () => {
      await nestedUpdate(row.id);
      return { error: "catalog.notFound" };
    });
    expect(failed).toEqual({ data: { error: "catalog.notFound" } });
    expect(await revision(row.id)).toBe(1);
    expect(await t.db.select().from(s.mcpMutation).where(eq(s.mcpMutation.requestId, args.requestId))).toHaveLength(0);
    const logs = await t.db.select().from(s.auditLog).where(eq(s.auditLog.action, "mcp_nested_update"));
    expect(logs.every((log) => (log.details as { productId?: string }).productId !== row.id)).toBe(true);
    expect(await executeMcpMutation(args, () => nestedUpdate(row.id))).toMatchObject({ data: { ok: true }, revision: 2 });
  });

  it("rolls back nested service writes and allows retry after an exception", async () => {
    const row = await product();
    const args = request(row.id);
    await expect(executeMcpMutation(args, async () => {
      await nestedUpdate(row.id);
      throw new Error("service failed");
    })).rejects.toThrow("service failed");
    expect(await revision(row.id)).toBe(1);
    expect(await executeMcpMutation(args, () => nestedUpdate(row.id))).toMatchObject({ revision: 2 });
  });

  it("rejects a stale snapshot after a panel update, without calling the service", async () => {
    const row = await product();
    await t.db.update(s.products).set({ name: "Panel edit" }).where(eq(s.products.id, row.id));
    expect(await revision(row.id)).toBe(2);
    const never = vi.fn(async () => ({ ok: true }));
    expect(await executeMcpMutation(request(row.id), never)).toEqual({ error: "conflict" });
    expect(await executeMcpMutation(request(randomUUID()), never)).toEqual({ error: "conflict" });
    expect(never).not.toHaveBeenCalled();
    await t.db.update(s.products).set({ revision: 3 }).where(eq(s.products.id, row.id));
    expect(await revision(row.id)).toBe(3);
  });

  it("serializes simultaneous retries and independent writes against one expected revision", async () => {
    const row = await product();
    const args = request(row.id);
    const service = vi.fn(() => nestedUpdate(row.id));
    const results = await Promise.all([
      executeMcpMutation(args, service), executeMcpMutation(args, service),
    ]);
    expect(service).toHaveBeenCalledTimes(1);
    expect(results).toContainEqual({ data: { ok: true, productId: row.id }, revision: 2 });
    expect(results).toContainEqual({ data: { ok: true, productId: row.id }, revision: 2, replayed: true });
    const competing = await Promise.all([
      executeMcpMutation(request(row.id, { expectedRevision: 2 }), async () => {
        await getDb().update(s.products).set({ name: "First competitor" }).where(eq(s.products.id, row.id));
        return { ok: true };
      }),
      executeMcpMutation(request(row.id, { expectedRevision: 2 }), async () => {
        await getDb().update(s.products).set({ name: "Second competitor" }).where(eq(s.products.id, row.id));
        return { ok: true };
      }),
    ]);
    expect(competing.filter((result) => "error" in result && result.error === "conflict")).toHaveLength(1);
    expect(await revision(row.id)).toBe(3);
  });

  it("persists idempotency for global creation and normalizes JSON results", async () => {
    const args = request(null, { expectedRevision: undefined });
    const create = vi.fn(async () => {
      const [row] = await getDb().insert(s.products).values({ slug: randomUUID(), name: "Global", theme: DEFAULT_THEME }).returning({ id: s.products.id });
      return { ok: true, id: row!.id, date: new Date("2026-01-01T00:00:00Z") };
    });
    const [first, second] = await Promise.all([executeMcpMutation(args, create), executeMcpMutation(args, create)]);
    expect(second).toEqual({ ...first, replayed: true });
    expect(create).toHaveBeenCalledTimes(1);
    expect(first).toMatchObject({ data: { date: "2026-01-01T00:00:00.000Z" } });
  });
});

describe("catalog revision triggers", () => {
  it("increments the product for every catalog table changed directly by the panel", async () => {
    const p = await product();
    let expected = 1;
    const bumped = async (change: PromiseLike<unknown>) => { await change; expect(await revision(p.id)).toBe(++expected); };
    const section = randomUUID();
    const moduleId = randomUUID();
    const offer = randomUUID();
    const item = randomUUID();
    await bumped(t.db.insert(s.sections).values({ id: section, productId: p.id, position: 0, title: {} }));
    await bumped(t.db.insert(s.modules).values({ id: moduleId, productId: p.id, slug: "module", position: 0, title: {}, description: {}, kind: "standard" }));
    await bumped(t.db.insert(s.contentItems).values({ id: item, moduleId, position: 0, type: "pdf", title: {} }));
    await bumped(t.db.insert(s.contentFiles).values({ itemId: item, locale: "pt-BR", r2Key: "file.pdf" }));
    await bumped(t.db.insert(s.offerables).values({ id: offer, productId: p.id, slug: "offer", name: "Offer", kind: "main" }));
    await bumped(t.db.insert(s.offerableModules).values({ offerableId: offer, moduleId }));
    await bumped(t.db.insert(s.banners).values({ productId: p.id, position: 0, imageKey: "banner.webp", alt: {} }));
    await bumped(t.db.insert(s.gatewayOffers).values({ gateway: "cakto", externalOfferId: randomUUID(), offerableId: offer, locale: "pt-BR", checkoutUrl: "https://example.test" }));
    await bumped(t.db.update(s.contentFiles).set({ r2Key: "changed.pdf" }).where(eq(s.contentFiles.itemId, item)));
    await bumped(t.db.delete(s.contentFiles).where(eq(s.contentFiles.itemId, item)));
    await bumped(t.db.delete(s.contentItems).where(eq(s.contentItems.id, item)));
    await bumped(t.db.delete(s.offerableModules).where(eq(s.offerableModules.offerableId, offer)));
  });

  it("invalidates both products when a panel moves a module between products", async () => {
    const first = await product();
    const second = await product();
    const [movedModule] = await t.db.insert(s.modules).values({ productId: first.id, slug: "move", position: 0, title: {}, description: {}, kind: "standard" }).returning();
    await t.db.update(s.modules).set({ productId: second.id }).where(eq(s.modules.id, movedModule!.id));
    expect(await revision(first.id)).toBe(3);
    expect(await revision(second.id)).toBe(2);
  });
});
