import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { DEFAULT_THEME } from "@/theme/tokens";
import { createTestDb } from "./db";

let t: Awaited<ReturnType<typeof createTestDb>>;
const requestHeaders = { current: new Headers() };
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => requestHeaders.current, cookies: async () => ({}) }));
vi.mock("@/db", () => ({ getDb: () => t.db }));

vi.stubEnv("BETTER_AUTH_SECRET", "test-secret-with-at-least-32-characters!");
vi.stubEnv("BETTER_AUTH_URL", "https://membros.example.test");

const { getAuth, sendAccessEmail, setPasswordMailer } = await import("@/server/auth");
const { requireAdmin, requireMember, getMember } = await import("@/server/session");

const PASSWORD = "senha-forte-de-teste-123";
let n = 0;

async function createUser(extra: Partial<typeof s.user.$inferInsert> = {}) {
  const id = `u${++n}`;
  const email = `pessoa${n}@example.test`;
  await t.db.insert(s.user).values({ id, name: `Pessoa ${n}`, email, ...extra });
  const password = await (await getAuth().$context).password.hash(PASSWORD);
  await t.db.insert(s.account).values({ id: `a${n}`, accountId: id, providerId: "credential", userId: id, password });
  return { id, email };
}

async function signIn(email: string) {
  const { headers } = await getAuth().api.signInEmail({ body: { email, password: PASSWORD }, returnHeaders: true });
  // Forward the session cookie the way a browser would.
  const cookie = (headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  return new Headers({ cookie });
}

const sessionsOf = (userId: string) =>
  t.db.select().from(s.session).where(eq(s.session.userId, userId)).orderBy(s.session.createdAt);

beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(s.products).values({ slug: "produto-base", name: "Produto Base", hosts: ["app.example.test"], theme: DEFAULT_THEME });
});
afterAll(() => t.close());
beforeEach(() => {
  requestHeaders.current = new Headers();
});

describe("Better Auth config", () => {
  it("rejects public sign-up", async () => {
    await expect(
      getAuth().api.signUpEmail({ body: { email: "novo@example.test", password: PASSWORD, name: "Novo" } }),
    ).rejects.toThrow();
    expect(await t.db.select().from(s.user).where(eq(s.user.email, "novo@example.test"))).toHaveLength(0);
  });

  it("keeps only the 2 most recent sessions", async () => {
    const { id, email } = await createUser();
    await signIn(email);
    const [first] = await sessionsOf(id);
    await signIn(email);
    await signIn(email);
    const left = await sessionsOf(id);
    expect(left).toHaveLength(2);
    expect(left.map((row) => row.id)).not.toContain(first?.id);
  });

  it("admin with 2FA: password step does not prune the 2 live sessions", async () => {
    const { id, email } = await createUser({ role: "admin" });
    await signIn(email);
    await signIn(email);
    const before = (await sessionsOf(id)).map((row) => row.id);
    await t.db.update(s.user).set({ twoFactorEnabled: true }).where(eq(s.user.id, id));
    const res = await getAuth().api.signInEmail({ body: { email, password: PASSWORD } });
    expect(res).toMatchObject({ twoFactorRedirect: true });
    expect((await sessionsOf(id)).map((row) => row.id)).toEqual(before);
  });

  it("refuses sign-in for a blocked user with ACCOUNT_BLOCKED", async () => {
    const { id, email } = await createUser({ blockedAt: new Date(), blockedReason: "chargeback" });
    await expect(signIn(email)).rejects.toMatchObject({ body: { code: "ACCOUNT_BLOCKED" } });
    expect(await sessionsOf(id)).toHaveLength(0);
  });

  it("ignores role sent by the client", async () => {
    const { id, email } = await createUser();
    const headers = await signIn(email);
    await expect(getAuth().api.updateUser({ headers, body: { role: "admin" } as never })).rejects.toMatchObject({
      body: { code: "FIELD_NOT_ALLOWED" },
    });
    await getAuth().api.updateUser({ headers, body: { name: "Novo nome" } });
    const [row] = await t.db.select().from(s.user).where(eq(s.user.id, id));
    expect(row?.role).toBe("member");
    expect(row?.name).toBe("Novo nome");
  });
});

describe("sendAccessEmail", () => {
  it("sends a welcome link to the product host", async () => {
    const calls: Parameters<Parameters<typeof setPasswordMailer>[0]>[0][] = [];
    setPasswordMailer(async (args) => void calls.push(args));
    const { id, email } = await createUser();
    await sendAccessEmail(id, "welcome", "app.example.test");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.kind).toBe("welcome");
    expect(calls[0]?.user.email).toBe(email);
    expect(calls[0]?.host).toBe("app.example.test");
    expect(calls[0]?.link.startsWith("https://app.example.test/definir-senha?token=")).toBe(true);
  });

  it("uses the reset template for /redefinir-senha and the token works", async () => {
    const calls: Parameters<Parameters<typeof setPasswordMailer>[0]>[0][] = [];
    setPasswordMailer(async (args) => void calls.push(args));
    const { id } = await createUser();
    await sendAccessEmail(id, "reset", "app.example.test");
    expect(calls[0]?.kind).toBe("reset");
    const link = new URL(calls[0]?.link ?? "");
    expect(link.origin + link.pathname).toBe("https://app.example.test/redefinir-senha");
    const token = link.searchParams.get("token") ?? "";
    await getAuth().api.resetPassword({ body: { newPassword: crypto.randomUUID(), token } });
  });

  it("over HTTP, accepts product hosts and refuses other redirect hosts", async () => {
    const calls: unknown[] = [];
    setPasswordMailer(async (args) => void calls.push(args));
    const { email } = await createUser();
    const post = (redirectTo: string) =>
      getAuth().handler(
        new Request("https://membros.example.test/api/auth/request-password-reset", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email, redirectTo }),
        }),
      );
    expect((await post("https://evil.example/redefinir-senha")).status).toBe(403);
    expect(calls).toHaveLength(0);
    expect((await post("https://app.example.test/redefinir-senha")).status).toBe(200);
    expect(calls).toHaveLength(1);
  });
});

describe("session guards", () => {
  it("requireAdmin: member gets notFound", async () => {
    const { email } = await createUser();
    requestHeaders.current = await signIn(email);
    await expect(requireAdmin()).rejects.toMatchObject({ digest: expect.stringContaining("404") });
  });

  it("requireAdmin: no session gets notFound", async () => {
    await expect(requireAdmin()).rejects.toMatchObject({ digest: expect.stringContaining("404") });
  });

  it("requireAdmin: admin without 2FA is sent to /admin/seguranca", async () => {
    const { email } = await createUser({ role: "admin" });
    requestHeaders.current = await signIn(email);
    await expect(requireAdmin()).rejects.toMatchObject({ digest: expect.stringContaining("/admin/seguranca") });
  });

  it("requireAdmin: admin with 2FA passes", async () => {
    const { id, email } = await createUser({ role: "admin" });
    requestHeaders.current = await signIn(email);
    // Enabled after sign-in so the test needs no TOTP step; role and 2FA are re-read from the DB.
    await t.db.update(s.user).set({ twoFactorEnabled: true }).where(eq(s.user.id, id));
    expect((await requireAdmin()).user.id).toBe(id);
  });

  it("ADMIN_HOST: admin only on that host; members there are sent to /admin", async () => {
    const { id, email } = await createUser({ role: "admin" });
    const cookie = (await signIn(email)).get("cookie") ?? "";
    await t.db.update(s.user).set({ twoFactorEnabled: true }).where(eq(s.user.id, id));
    vi.stubEnv("ADMIN_HOST", "controle.example.test");
    try {
      requestHeaders.current = new Headers({ cookie, host: "membros.example.test" });
      await expect(requireAdmin()).rejects.toMatchObject({ digest: expect.stringContaining("404") });
      requestHeaders.current = new Headers({ cookie, host: "controle.example.test:443" });
      expect((await requireAdmin()).user.id).toBe(id);
      await expect(requireMember()).rejects.toMatchObject({ digest: expect.stringContaining("/admin") });
    } finally {
      vi.stubEnv("ADMIN_HOST", "");
    }
  });

  it("ADMIN_HOST: members cannot sign in there, admins can", async () => {
    const member = await createUser();
    const admin = await createUser({ role: "admin" });
    vi.stubEnv("ADMIN_HOST", "controle.example.test");
    try {
      const headers = new Headers({ host: "controle.example.test" });
      await expect(
        getAuth().api.signInEmail({ body: { email: member.email, password: PASSWORD }, headers }),
      ).rejects.toMatchObject({ body: { code: "ADMIN_ONLY" } });
      expect(await sessionsOf(member.id)).toHaveLength(0);
      await getAuth().api.signInEmail({ body: { email: admin.email, password: PASSWORD }, headers });
      expect(await sessionsOf(admin.id)).toHaveLength(1);
      await getAuth().api.signInEmail({ body: { email: member.email, password: PASSWORD }, headers: new Headers({ host: "app.example.test" }) });
      expect(await sessionsOf(member.id)).toHaveLength(1);
    } finally {
      vi.stubEnv("ADMIN_HOST", "");
    }
  });

  it("ADMIN_HOST: no password reset requests from that host", async () => {
    const { email } = await createUser({ role: "admin" });
    vi.stubEnv("ADMIN_HOST", "controle.example.test");
    try {
      const sent: string[] = [];
      setPasswordMailer(async ({ user }) => { sent.push(user.email); });
      await expect(getAuth().api.requestPasswordReset({
        body: { email, redirectTo: "https://controle.example.test/redefinir-senha" },
        headers: new Headers({ host: "controle.example.test" }),
      })).rejects.toMatchObject({ status: "NOT_FOUND" });
      expect(sent).toEqual([]);
    } finally {
      vi.stubEnv("ADMIN_HOST", "");
    }
  });

  it("requireAdmin setup: admin without 2FA reaches the 2FA page", async () => {
    const { id, email } = await createUser({ role: "admin" });
    requestHeaders.current = await signIn(email);
    expect((await requireAdmin({ setup: true })).user.id).toBe(id);
  });

  it("getMember: blocked after sign-in returns null and drops the session", async () => {
    const { id, email } = await createUser();
    requestHeaders.current = await signIn(email);
    expect((await getMember())?.user.id).toBe(id);
    await t.db.update(s.user).set({ blockedAt: new Date() }).where(eq(s.user.id, id));
    expect(await getMember()).toBeNull();
    expect(await sessionsOf(id)).toHaveLength(0);
  });
});
