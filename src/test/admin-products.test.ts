import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { DEFAULT_THEME } from "@/theme/tokens";
import { createTestDb } from "./db";

let t: Awaited<ReturnType<typeof createTestDb>>;
const requestHeaders = { current: new Headers() };
const putR2Object = vi.fn<(key: string, body: Uint8Array, contentType: string) => Promise<void>>(async () => {});
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => requestHeaders.current, cookies: async () => ({}) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/db", () => ({ getDb: () => t.db }));
vi.mock("@/server/r2", async (orig) => ({ ...(await orig<typeof import("@/server/r2")>()), putR2Object }));
vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-with-at-least-32-characters!");
vi.stubEnv("BETTER_AUTH_URL", "https://membros.example.test");
vi.stubEnv("R2_ACCOUNT_ID", "acct");
vi.stubEnv("R2_BRAND_BUCKET", "brand-bucket");
vi.stubEnv("R2_BRAND_ACCESS_KEY_ID", "brand-key");
vi.stubEnv("R2_BRAND_SECRET_ACCESS_KEY", "brand-secret");

const { getAuth } = await import("@/server/auth");
const products = await import("@/server/admin/products");
const { getProductByHost } = await import("@/server/product");
const { GET } = await import("@/app/api/brand/[slug]/[asset]/route");

const PASSWORD = "senha-forte-de-teste-123";
const NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };
let n = 0;

async function signedIn(extra: Partial<typeof s.user.$inferInsert> = {}, twoFactor = false) {
  const id = `pr${++n}`;
  const email = `produto-adm${n}@example.test`;
  await t.db.insert(s.user).values({ id, name: `Adm ${n}`, email, ...extra });
  const password = await (await getAuth().$context).password.hash(PASSWORD);
  await t.db.insert(s.account).values({ id: `pra${n}`, accountId: id, providerId: "credential", userId: id, password });
  const { headers } = await getAuth().api.signInEmail({ body: { email, password: PASSWORD }, returnHeaders: true });
  requestHeaders.current = new Headers({ cookie: (headers.get("set-cookie") ?? "").split(";")[0] ?? "" });
  if (twoFactor) await t.db.update(s.user).set({ twoFactorEnabled: true }).where(eq(s.user.id, id));
  return id;
}
const asAdmin = () => signedIn({ role: "admin" }, true);

let baseProductId: string;
const product = async (id = baseProductId) => (await t.db.select().from(s.products).where(eq(s.products.id, id)))[0]!;
const audits = async (action: string) => t.db.select().from(s.auditLog).where(eq(s.auditLog.action, action));

const colors = { accent: "#ff4500", background: "#050505", surface: "#111111", text: "#f5f2f0", headingFont: "lora" };
const update = (extra: Record<string, unknown> = {}) =>
  products.updateProduct({ productId: baseProductId, name: "Produto Base 2", hosts: [], emailFrom: "", ...colors, ...extra });

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
const upload = (bytes: number[] | Uint8Array, name = "logo.png", kind = "logo", productId = baseProductId) => {
  const fd = new FormData();
  fd.set("productId", productId);
  fd.set("kind", kind);
  fd.set("file", new File([new Uint8Array(bytes)], name, { type: "image/png" }));
  return products.uploadBrandAsset(fd);
};

beforeAll(async () => {
  t = await createTestDb();
  const rows = await t.db.insert(s.products).values([
    { slug: "produto-base", name: "Produto Base", hosts: [], theme: DEFAULT_THEME },
    { slug: "outro", name: "Outro", hosts: ["outro.com"], theme: DEFAULT_THEME },
  ]).returning();
  baseProductId = rows[0]!.id;
});
afterAll(() => t.close());
beforeEach(() => {
  requestHeaders.current = new Headers();
  putR2Object.mockClear();
});

describe("every action is admin-only", () => {
  const calls: [string, () => Promise<unknown>][] = [
    ["createProduct", () => products.createProduct({ slug: "novo", name: "Novo", ...colors })],
    ["updateProduct", () => update()],
    ["uploadBrandAsset", () => upload(PNG)],
  ];
  it.each(calls)("%s as member: 404 and nothing written", async (_name, call) => {
    await signedIn();
    const before = [await product(), (await t.db.select().from(s.auditLog)).length];
    await expect(call()).rejects.toMatchObject(NOT_FOUND);
    expect([await product(), (await t.db.select().from(s.auditLog)).length]).toEqual(before);
    expect(putR2Object).not.toHaveBeenCalled();
  });
});

describe("createProduct", () => {
  const create = () => products.createProduct({ slug: "novo-admin", name: "Novo", ...colors });

  it("requires a session and 2FA before creating", async () => {
    await expect(create()).rejects.toMatchObject(NOT_FOUND);
    await signedIn({ role: "admin" });
    await expect(create()).rejects.toMatchObject({ digest: expect.stringContaining("/admin/seguranca") });
    expect(await t.db.select().from(s.products).where(eq(s.products.slug, "novo-admin"))).toEqual([]);
  });

  it("creates for an authenticated admin and refuses duplicate slugs", async () => {
    await asAdmin();
    expect(await create()).toMatchObject({ ok: true, id: expect.any(String) });
    expect(await create()).toEqual({ error: "product.slugTaken" });
  });
});

describe("updateProduct", () => {
  it("rejects a low-contrast theme with field errors and saves nothing", async () => {
    await asAdmin();
    const before = await product();
    const r = await update({ text: "#111111", accent: "#060606" });
    expect(r).toEqual({ error: "product.themeInvalid", fields: { text: "product.contrastText", accent: "product.contrastAccent" } });
    expect(await product()).toEqual(before);
  });

  it("normalizes hosts and is found by getProductByHost", async () => {
    await asAdmin();
    expect(await update({ hosts: ["HTTPS://App.example.test/", " membros.example.test:443/x ", "app.example.test"] })).toEqual({ ok: true });
    expect((await product()).hosts).toEqual(["app.example.test", "membros.example.test"]);
    expect((await getProductByHost("app.example.test"))?.id).toBe(baseProductId);
  });

  it("rejects an invalid host", async () => {
    await asAdmin();
    expect(await update({ hosts: ["not a host"] })).toMatchObject({ error: "product.invalidHost", fields: { hosts: "product.invalidHost" } });
    expect(await update({ hosts: Array.from({ length: 11 }, (_, i) => `h${i}.example.com`) })).toEqual({ error: "invalid_input" });
  });

  it("rejects IPv4 hosts", async () => {
    await asAdmin();
    for (const ip of ["1.2.3.4", "http://10.0.0.1:3000/"]) {
      expect(await update({ hosts: [ip] })).toMatchObject({ error: "product.invalidHost" });
    }
  });

  it("refuses to drop the host the admin is on, nothing saved", async () => {
    await asAdmin();
    requestHeaders.current.set("host", "App.example.test:443");
    const before = await product();
    expect(before.hosts).toContain("app.example.test");
    for (const hosts of [["membros.example.test"], []]) {
      expect(await update({ hosts })).toEqual({ error: "product.currentHostRequired", fields: { hosts: "product.currentHostRequired" } });
    }
    expect(await product()).toEqual(before);
    // Keeping it (or editing from a host the product does not own) still saves.
    expect(await update({ hosts: before.hosts })).toEqual({ ok: true });
    requestHeaders.current.set("host", "localhost:3000");
    expect(await update({ hosts: before.hosts })).toEqual({ ok: true });
  });

  it("rejects ADMIN_HOST as a product host", async () => {
    await asAdmin();
    vi.stubEnv("ADMIN_HOST", "controle.example.test");
    try {
      requestHeaders.current.set("host", "controle.example.test");
      expect(await update({ hosts: ["controle.example.test"] })).toEqual({ error: "product.hostTaken", fields: { hosts: "product.hostTaken" } });
    } finally {
      vi.stubEnv("ADMIN_HOST", "");
    }
  });

  it("rejects a host owned by another product", async () => {
    await asAdmin();
    expect(await update({ hosts: ["OUTRO.com"] })).toMatchObject({ error: "product.hostTaken" });
    expect((await product()).hosts).toEqual(["app.example.test", "membros.example.test"]);
  });

  it("validates emailFrom", async () => {
    await asAdmin();
    expect(await update({ emailFrom: "Produto Base <bad>" })).toMatchObject({ error: "product.invalidEmailFrom" });
    expect(await update({ emailFrom: "Produto\nBase <ola@example.test>" })).toMatchObject({ error: "product.invalidEmailFrom" });
    expect(await update({ emailFrom: "ola@example.test" })).toEqual({ ok: true });
    expect((await product()).emailFrom).toBe("ola@example.test");
    expect(await update({ replyTo: "suporte" })).toMatchObject({ error: "product.invalidReplyTo" });
    expect(await update({ replyTo: "suporte@example.com" })).toEqual({ ok: true });
    expect((await product()).replyTo).toBe("suporte@example.com");
  });

  it("saves name, hosts, emailFrom and colors, keeps brand keys, writes audit", async () => {
    const adminId = await asAdmin();
    const r = await update({ hosts: ["app.example.test"], emailFrom: "Produto Base <ola@example.test>", accent: "#FF6600" });
    expect(r).toEqual({ ok: true });
    const p = await product();
    expect(p).toMatchObject({ name: "Produto Base 2", hosts: ["app.example.test"], emailFrom: "Produto Base <ola@example.test>" });
    expect(p.theme).toEqual({ ...DEFAULT_THEME, accent: "#ff6600", headingFont: "lora" });
    const [row] = (await audits("update_product")).slice(-1);
    expect(row).toMatchObject({ actorId: adminId, details: { productId: baseProductId, hosts: ["app.example.test"] } });
  });
});

describe("uploadBrandAsset", () => {
  it("accepts a PNG: new key, theme.logoKey updated, stored with image/png, audited", async () => {
    await asAdmin();
    expect(await upload(PNG)).toEqual({ ok: true });
    const key = (await product()).theme.logoKey;
    expect(key).toMatch(/^produto-base\/brand\/logo-\d+\.png$/);
    expect(putR2Object).toHaveBeenCalledWith(key, expect.any(Uint8Array), "image/png");
    expect((await audits("upload_brand_asset")).at(-1)?.details).toMatchObject({ productId: baseProductId, kind: "logo", key });
  });

  it("accepts an ICO favicon", async () => {
    await asAdmin();
    expect(await upload([0, 0, 1, 0, 1, 0], "favicon.ico", "favicon")).toEqual({ ok: true });
    expect((await product()).theme.faviconKey).toMatch(/^produto-base\/brand\/favicon-\d+\.ico$/);
    expect(putR2Object).toHaveBeenCalledWith(expect.any(String), expect.any(Uint8Array), "image/x-icon");
  });

  it("accepts a WebP", async () => {
    await asAdmin();
    const webp = [..."RIFF"].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [..."WEBP"].map((c) => c.charCodeAt(0)));
    expect(await upload(webp, "logo.webp")).toEqual({ ok: true });
    expect((await product()).theme.logoKey).toMatch(/^produto-base\/brand\/logo-\d+\.webp$/);
  });

  it.each([
    ["SVG", [...'<svg xmlns="http://www.w3.org/2000/svg"></svg>'].map((c) => c.charCodeAt(0)), "logo.svg"],
    ["JPEG bytes under a .png name", [0xff, 0xd8, 0xff, 0xe0, 0, 0x10], "logo.png"],
    ["ICO as logo", [0, 0, 1, 0, 1, 0], "logo.ico"],
  ])("rejects %s", async (_label, bytes, name) => {
    await asAdmin();
    const before = await product();
    expect(await upload(bytes, name)).toMatchObject({ error: "product.badFileType" });
    expect(putR2Object).not.toHaveBeenCalled();
    expect(await product()).toEqual(before);
  });

  it("rejects files over 1 MB", async () => {
    await asAdmin();
    const big = new Uint8Array(1_000_001);
    big.set(PNG);
    expect(await upload(big)).toMatchObject({ error: "product.fileTooLarge" });
    expect(putR2Object).not.toHaveBeenCalled();
  });

  it("rejects an unknown product and bad fields", async () => {
    await asAdmin();
    expect(await upload(PNG, "logo.png", "logo", "00000000-0000-4000-8000-000000000001")).toEqual({ error: "product.notFound" });
    expect(await upload(PNG, "logo.png", "cover")).toEqual({ error: "invalid_input" });
    expect(await products.uploadBrandAsset({ productId: baseProductId, kind: "logo", key: "x/../y" })).toEqual({ error: "invalid_input" });
    expect(putR2Object).not.toHaveBeenCalled();
  });
});

describe("brand route", () => {
  it("signs from the brand bucket", async () => {
    const res = await GET(new Request("https://x/api/brand/outro/logo"), { params: Promise.resolve({ slug: "outro", asset: "logo" }) });
    expect(res.status).toBe(302);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("X-Amz-Signature");
    expect(location).toContain("brand-bucket");
    expect(location).not.toContain("content-bucket");
  });
});
