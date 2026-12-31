import { afterAll, beforeAll, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { DEFAULT_THEME } from "@/theme/tokens";
import { createTestDb } from "@/test/db";

vi.mock("server-only", () => ({}));
let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("@/db", () => ({ getDb: () => t.db }));
const { purgeMcpHistory } = await import("./history");
beforeAll(async () => { t = await createTestDb(); });
afterAll(() => t.close());

it("expires receipts and tickets older than 30 days without touching current records", async () => {
  await t.db.insert(s.user).values({ id: "history-admin", name: "History", email: "history@example.test" });
  const old = new Date(Date.now() - 31 * 86_400_000);
  await t.db.insert(s.mcpMutation).values([
    { actorId: "history-admin", tool: "old", requestId: crypto.randomUUID(), inputHash: "old", result: {}, createdAt: old },
    { actorId: "history-admin", tool: "recent", requestId: crypto.randomUUID(), inputHash: "recent", result: {} },
  ]);
  const [product] = await t.db.insert(s.products).values({ slug: "history", name: "History", theme: DEFAULT_THEME }).returning();
  await t.db.insert(s.mcpAssetUpload).values([
    { actorId: "history-admin", productId: product!.id, purpose: "pdf", size: 1, expiresAt: old },
    { actorId: "history-admin", productId: product!.id, purpose: "pdf", size: 1, expiresAt: new Date() },
  ]);
  await purgeMcpHistory();
  expect(await t.db.select({ tool: s.mcpMutation.tool }).from(s.mcpMutation)).toEqual([{ tool: "recent" }]);
  expect(await t.db.select().from(s.mcpAssetUpload)).toHaveLength(1);
});
