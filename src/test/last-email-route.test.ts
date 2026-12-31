import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { sentEmails, sendEmail } = await import("@/server/email/send");
const { GET } = await import("@/app/api/test/last-email/route");

const call = (q = "") => GET(new Request(`http://localhost/api/test/last-email${q}`));
const mail = { subject: "s", html: "h", text: "t" };

describe("test-only last-email route", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    sentEmails.length = 0;
  });

  it("404s when E2E is unset, even with e-mail captured", async () => {
    await sendEmail("a@example.test", mail, "from@example.test");
    vi.stubEnv("E2E", "");
    expect((await call()).status).toBe(404);
  });

  it("404s in production even with E2E=1", async () => {
    await sendEmail("a@example.test", mail, "from@example.test");
    vi.stubEnv("E2E", "1");
    vi.stubEnv("NODE_ENV", "production");
    expect((await call()).status).toBe(404);
  });

  it("returns the last e-mail (filtered by to) when E2E=1 outside production", async () => {
    vi.stubEnv("E2E", "1");
    expect((await call()).status).toBe(404);
    await sendEmail("a@example.test", mail, "from@example.test");
    await sendEmail("b@example.test", mail, "from@example.test");
    expect(((await (await call("?to=a@example.test")).json()) as { to: string }).to).toBe("a@example.test");
    expect(((await (await call()).json()) as { to: string }).to).toBe("b@example.test");
  });
});

describe("sendEmail capture gate", () => {
  it("in production with E2E=1 calls Resend and captures nothing; caps the sink at 100", async () => {
    vi.resetModules();
    const send = vi.fn().mockResolvedValue({ error: null });
    vi.doMock("resend", () => ({ Resend: class { emails = { send }; } }));
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("EMAIL_FROM", "from@example.test");
    const mod = await import("@/server/email/send");
    mod.sentEmails.length = 0;
    vi.stubEnv("E2E", "1");
    vi.stubEnv("NODE_ENV", "production");
    await mod.sendEmail("a@example.test", mail);
    expect(send).toHaveBeenCalledOnce();
    expect(mod.sentEmails).toHaveLength(0);
    vi.stubEnv("NODE_ENV", "test");
    for (let i = 0; i < 105; i++) await mod.sendEmail(`u${i}@example.test`, mail);
    expect(mod.sentEmails).toHaveLength(100);
    vi.unstubAllEnvs();
    vi.doUnmock("resend");
  });
});
