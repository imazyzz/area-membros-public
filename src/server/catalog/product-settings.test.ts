import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { createTestDb } from "@/test/db";
import { DEFAULT_THEME } from "@/theme/tokens";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: () => { throw new Error("No browser context"); } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("@/db", () => ({ getDb: () => t.db }));
const { updateProduct } = await import("@/server/catalog/product-settings");
const { revalidatePath } = await import("next/cache");
const ctx = { admin: { user: { id: "service-admin" } } };
let productId: string;

beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(s.user).values({ id: ctx.admin.user.id, name: "Admin", email: "service@example.test" });
  const [row] = await t.db.insert(s.products).values({ slug: "service", name: "Service", hosts: ["service.example.test"], theme: DEFAULT_THEME }).returning();
  productId = row!.id;
});
afterAll(() => t.close());

it("protects a supplied browser host and executes without cookies or cache invalidation", async () => {
  const input = updateProduct.schema.parse({
    productId, name: "Changed", hosts: [], emailFrom: "", ...DEFAULT_THEME,
  });
  expect(await updateProduct.execute(input, { ...ctx, currentHost: "service.example.test:443" }))
    .toEqual({ error: "product.currentHostRequired", fields: { hosts: "product.currentHostRequired" } });
  expect(await updateProduct.execute(input, ctx)).toEqual({ ok: true });
  const [row] = await t.db.select().from(s.products).where(eq(s.products.id, productId));
  expect(row).toMatchObject({ name: "Changed", hosts: [] });
  expect(revalidatePath).not.toHaveBeenCalled();
});
