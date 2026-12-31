import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { t as tr } from "@/i18n";
import { DEFAULT_THEME } from "@/theme/tokens";
import { createTestDb } from "./db";

let db: Awaited<ReturnType<typeof createTestDb>>;
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ getDb: () => db.db }));
vi.mock("next/headers", () => ({ headers: vi.fn(), cookies: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("@/server/r2", () => ({ signR2Get: vi.fn(async (key: string) => `https://r2.test/${key}?sig=1`) }));

const { renderEmail } = await import("@/server/email/templates");
const { sendEmail, sendPasswordEmail, sentEmails } = await import("@/server/email/send");
const { GET } = await import("@/app/api/brand/[slug]/[asset]/route");
const { signR2Get } = await import("@/server/r2");
vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-with-at-least-32-characters!");
vi.stubEnv("BETTER_AUTH_URL", "https://membros.example.test");
const { getAuth, sendAccessEmail } = await import("@/server/auth");

const baseProduct = {
  id: "p1", slug: "produto-base", name: "Produto Base", hosts: ["app.example.test"], theme: DEFAULT_THEME, emailFrom: "Produto Base <oi@example.test>",
} as typeof s.products.$inferSelect;
const base = { locale: "pt-BR", product: baseProduct, link: "https://x/y", name: "Ana", host: "app.example.test" } as const;

beforeAll(async () => {
  db = await createTestDb();
  await db.db.insert(s.products).values({ slug: "produto-base", name: "Produto Base", hosts: ["app.example.test"], theme: DEFAULT_THEME });
  vi.stubEnv("EMAIL_FROM", "Fallback <fallback@example.test>");
});
afterAll(() => db.close());
beforeEach(() => {
  sentEmails.length = 0;
});

describe("renderEmail", () => {
  it.each(["welcome", "reset", "new_content"] as const)("%s: link, accent, logo, subject, plain text", (kind) => {
    const out = renderEmail(kind, base);
    expect(out.html).toContain("https://x/y");
    expect(out.html).toContain("#ff4500");
    expect(out.html).toContain("https://app.example.test/api/brand/produto-base/logo");
    expect(out.subject).toBe(tr("pt-BR", `email.${kind}.subject`));
    expect(out.text).toContain("https://x/y");
    expect(out.text).not.toMatch(/<[a-z/][^>]*>/i);
  });

  it("escapes name and link", () => {
    const out = renderEmail("welcome", { ...base, name: '<img src=x onerror="a()">', link: 'https://x/y?a=1&b="2"' });
    expect(out.html).not.toContain("<img src=x");
    expect(out.html).toContain("&lt;img");
    expect(out.html).toContain("a=1&amp;b=&quot;2&quot;");
  });
});

describe("sendEmail", () => {
  it("records in test env with product from", async () => {
    await sendEmail("ana@example.test", renderEmail("reset", base), baseProduct.emailFrom ?? undefined);
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]).toMatchObject({ to: "ana@example.test", from: "Produto Base <oi@example.test>" });
  });

  it("sendPasswordEmail uses product.emailFrom, else EMAIL_FROM", async () => {
    const user = { id: "u1", email: "ana@example.test", name: "Ana", locale: "pt-BR" as const };
    await sendPasswordEmail({ user, kind: "welcome", link: "https://a/b", product: baseProduct, host: "app.example.test" });
    await sendPasswordEmail({ user, kind: "reset", link: "https://a/b", product: { ...baseProduct, emailFrom: null }, host: "app.example.test" });
    expect(sentEmails.map((m) => m.from)).toEqual(["Produto Base <oi@example.test>", "Fallback <fallback@example.test>"]);
    expect(sentEmails[0]?.subject).toBe(tr("pt-BR", "email.welcome.subject"));
  });

  it("sets reply-to only when the product has one", async () => {
    const user = { id: "u1", email: "ana@example.test", name: "Ana", locale: "pt-BR" as const };
    sentEmails.length = 0;
    await sendPasswordEmail({ user, kind: "welcome", link: "https://a/b", product: { ...baseProduct, replyTo: "suporte@example.com" }, host: "app.example.test" });
    await sendPasswordEmail({ user, kind: "welcome", link: "https://a/b", product: { ...baseProduct, replyTo: null }, host: "app.example.test" });
    expect(sentEmails.map((m) => m.replyTo)).toEqual(["suporte@example.com", undefined]);
  });
});

describe("brand route", () => {
  const call = (slug: string, asset: string) =>
    GET(new Request("https://x/api/brand"), { params: Promise.resolve({ slug, asset }) });

  it("302 to signed logo/favicon URL with cache header", async () => {
    const res = await call("produto-base", "logo");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toContain(DEFAULT_THEME.logoKey);
    expect(res.headers.get("cache-control")).toBe("public, max-age=300");
    expect(signR2Get).toHaveBeenCalledWith(DEFAULT_THEME.logoKey, 3600);
    expect((await call("produto-base", "favicon")).headers.get("location")).toContain(DEFAULT_THEME.faviconKey);
  });

  it("404 for unknown slug or asset", async () => {
    expect((await call("nope", "logo")).status).toBe(404);
    expect((await call("produto-base", "secret")).status).toBe(404);
  });
});

describe("real mailer registered in auth", () => {
  it("sends the welcome e-mail branded by host", async () => {
    await db.db.insert(s.user).values({ id: "m1", name: "Maria", email: "maria@example.test" });
    await sendAccessEmail("m1", "welcome", "app.example.test");
    await vi.waitFor(() => expect(sentEmails).toHaveLength(1));
    expect(sentEmails[0]?.html).toContain("https://app.example.test/definir-senha?token=");
    expect(sentEmails[0]?.html).toContain("#ff4500");
    expect(sentEmails[0]?.html).toContain("Maria");
  });

  it("product without hosts: BETTER_AUTH_URL host falls back to the caller's product", async () => {
    await db.db.insert(s.products).values({ slug: "semhost", name: "Sem Host", hosts: [], theme: DEFAULT_THEME });
    await db.db.insert(s.user).values({ id: "m2", name: "Bia", email: "bia@example.test" });
    await sendAccessEmail("m2", "welcome", "membros.example.test", "semhost");
    await vi.waitFor(() => expect(sentEmails).toHaveLength(1));
    expect(sentEmails[0]?.html).toContain("https://membros.example.test/definir-senha?token=");
    expect(sentEmails[0]?.subject).toBe(tr("pt-BR", "email.welcome.subject"));
  });

  it("product hint does not apply to another unknown host", async () => {
    await sendAccessEmail("m2", "reset", "outro.example.test", "semhost").catch(() => {});
    await new Promise((r) => setTimeout(r, 50));
    expect(sentEmails).toHaveLength(0);
  });

  it("unknown host: nothing sent, no throw to the caller", async () => {
    await getAuth().api.requestPasswordReset({ body: { email: "maria@example.test", redirectTo: "https://membros.example.test/redefinir-senha" } });
    await new Promise((r) => setTimeout(r, 50));
    expect(sentEmails).toHaveLength(0);
  });
});
