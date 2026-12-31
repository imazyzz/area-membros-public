import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { DEFAULT_THEME } from "@/theme/tokens";
import { createTestDb } from "./db";

let t: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("@/db", () => ({ getDb: () => t.db }));

const { getProductByHost } = await import("@/server/product");

beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(s.products).values([
    { slug: "produto-base", name: "Produto Base", hosts: ["app.example.test"], theme: DEFAULT_THEME },
    { slug: "outro", name: "Outro", hosts: ["outro.com"], theme: DEFAULT_THEME },
  ]);
});
afterAll(() => t.close());
afterEach(() => vi.unstubAllEnvs());

describe("getProductByHost", () => {
  it("matches host ignoring port and case", async () => {
    expect((await getProductByHost("app.example.test:443"))?.slug).toBe("produto-base");
    expect((await getProductByHost("OUTRO.com"))?.slug).toBe("outro");
  });
  it("returns null for unknown host", async () => {
    expect(await getProductByHost("desconhecido.com")).toBeNull();
  });
  it("uses DEV_PRODUCT_SLUG on localhost outside production", async () => {
    vi.stubEnv("DEV_PRODUCT_SLUG", "outro");
    vi.stubEnv("NODE_ENV", "development");
    expect((await getProductByHost("localhost:3000"))?.slug).toBe("outro");
    expect(await getProductByHost("desconhecido.com")).toBeNull();
  });
  it("ignores DEV_PRODUCT_SLUG in production", async () => {
    vi.stubEnv("DEV_PRODUCT_SLUG", "outro");
    vi.stubEnv("NODE_ENV", "production");
    expect(await getProductByHost("localhost:3000")).toBeNull();
  });
});
