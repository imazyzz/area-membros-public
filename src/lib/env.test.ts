import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as env from "./env";

vi.mock("server-only", () => ({}));
afterEach(() => vi.unstubAllEnvs());

const required = [
  ["DATABASE_URL", "getDatabaseUrl", "postgresql://app:development@localhost:5432/app"],
  ["BETTER_AUTH_SECRET", "getBetterAuthSecret", "test-auth-secret-with-32-characters"],
  ["BETTER_AUTH_URL", "getBetterAuthUrl", "https://membros.example.test"],
  ["CAKTO_WEBHOOK_SECRET", "getCaktoWebhookSecret", "test-webhook-secret"],
  ["CAKTO_CLIENT_ID", "getCaktoClientId", "test-client-id"],
  ["CAKTO_CLIENT_SECRET", "getCaktoClientSecret", "test-client-secret"],
  ["R2_ACCOUNT_ID", "getR2AccountId", "test-account"],
  ["R2_BRAND_BUCKET", "getR2Bucket", "test-brand-bucket"],
  ["R2_BRAND_ACCESS_KEY_ID", "getR2AccessKeyId", "test-brand-key"],
  ["R2_BRAND_SECRET_ACCESS_KEY", "getR2SecretAccessKey", "test-brand-secret"],
  ["RESEND_API_KEY", "getResendApiKey", "test-resend-key"],
  ["EMAIL_FROM", "getEmailFrom", "Produto Base <ola@example.test>"],
] as const;

type Getter = () => unknown;
const getter = (name: string) => (env as unknown as Record<string, Getter>)[name];

describe.each(required)("%s", (key, getterName, value) => {
  it("returns the configured value", () => {
    vi.stubEnv(key, value);
    expect(getter(getterName)()).toBe(value);
  });

  it("throws naming only the variable when missing or empty", () => {
    for (const missing of [undefined, ""]) {
      vi.stubEnv(key, missing);
      expect(getter(getterName)).toThrow(`Invalid or missing environment variable: ${key}`);
    }
  });
});

describe("value handling", () => {
  it("does not leak a rejected value", () => {
    vi.stubEnv("BETTER_AUTH_URL", "not-a-url-sensitive-test-value");
    expect(env.getBetterAuthUrl).toThrow("BETTER_AUTH_URL");
    expect(env.getBetterAuthUrl).not.toThrow("sensitive-test-value");
  });

  it("requires BETTER_AUTH_SECRET with at least 32 characters", () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "x".repeat(31));
    expect(env.getBetterAuthSecret).toThrow("BETTER_AUTH_SECRET");
    vi.stubEnv("BETTER_AUTH_SECRET", "x".repeat(32));
    expect(env.getBetterAuthSecret()).toBe("x".repeat(32));
  });

  it("treats ADMIN_HOST as an optional bare hostname", () => {
    for (const unset of [undefined, ""]) {
      vi.stubEnv("ADMIN_HOST", unset);
      expect(env.getAdminHost()).toBeUndefined();
    }
    vi.stubEnv("ADMIN_HOST", "admin.example.com");
    expect(env.getAdminHost()).toBe("admin.example.com");
    for (const bad of ["https://admin.example.com", "Admin.example.com", "admin.example.com:443"]) {
      vi.stubEnv("ADMIN_HOST", bad);
      expect(env.getAdminHost).toThrow("ADMIN_HOST");
    }
  });

  it("treats DEV_PRODUCT_SLUG as optional", () => {
    vi.stubEnv("DEV_PRODUCT_SLUG", undefined);
    expect(env.getDevProductSlug()).toBeUndefined();
    vi.stubEnv("DEV_PRODUCT_SLUG", "");
    expect(env.getDevProductSlug()).toBeUndefined();
    vi.stubEnv("DEV_PRODUCT_SLUG", "produto-base");
    expect(env.getDevProductSlug()).toBe("produto-base");
  });

  it("treats the VAPID variables as optional and validates their format without echoing them", () => {
    for (const k of ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"]) vi.stubEnv(k, "");
    expect([env.getVapidPublicKey(), env.getVapidPrivateKey(), env.getVapidSubject()]).toEqual([undefined, undefined, undefined]);
    vi.stubEnv("VAPID_PUBLIC_KEY", "B".repeat(87));
    vi.stubEnv("VAPID_PRIVATE_KEY", "a".repeat(43));
    vi.stubEnv("VAPID_SUBJECT", "mailto:suporte@example.test");
    expect(env.getVapidPrivateKey()).toBe("a".repeat(43));
    expect(env.getVapidSubject()).toBe("mailto:suporte@example.test");
    vi.stubEnv("VAPID_PRIVATE_KEY", "secret-but-wrong-length");
    expect(env.getVapidPrivateKey).toThrow("VAPID_PRIVATE_KEY");
    expect(env.getVapidPrivateKey).not.toThrow("secret-but-wrong-length");
    vi.stubEnv("VAPID_SUBJECT", "http://example.test");
    expect(env.getVapidSubject).toThrow("VAPID_SUBJECT");
  });

  it("rejects a non-PostgreSQL database URL without exposing it", () => {
    vi.stubEnv("DATABASE_URL", "https://app:sensitive-test-value@example.invalid/db");
    expect(env.getDatabaseUrl).toThrow("DATABASE_URL");
    expect(env.getDatabaseUrl).not.toThrow("sensitive-test-value");
  });

  it("defaults LOG_LEVEL and rejects invalid levels", () => {
    vi.stubEnv("LOG_LEVEL", undefined);
    expect(env.getLogLevel()).toBe("info");
    vi.stubEnv("LOG_LEVEL", "");
    expect(env.getLogLevel()).toBe("info");
    vi.stubEnv("LOG_LEVEL", "not-a-level");
    expect(env.getLogLevel).toThrow("LOG_LEVEL");
  });
});

describe(".env.example", () => {
  const entries = readFileSync(new URL("../../.env.example", import.meta.url), "utf8")
    .split("\n")
    .filter((line) => line.trim() && !line.startsWith("#"))
    .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]);

  it("lists exactly the application variables, without values", () => {
    const expected = [
      ...required.map(([key]) => key),
      "DEV_PRODUCT_SLUG", "DATABASE_URL_UNPOOLED", "LOG_LEVEL", "ADMIN_HOST", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT", "CRON_SECRET",
    ];
    expect(entries.map(([key]) => key).sort()).toEqual(expected.sort());
    expect(entries.every(([, value]) => value === "")).toBe(true);
  });

  it("never uses NEXT_PUBLIC_", () => {
    expect(entries.some(([key]) => key?.startsWith("NEXT_PUBLIC_"))).toBe(false);
  });
});
