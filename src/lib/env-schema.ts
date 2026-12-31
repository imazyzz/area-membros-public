import { z } from "zod";

export const databaseUrlSchema = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return ["postgres:", "postgresql:"].includes(url.protocol) && Boolean(url.hostname);
  } catch {
    return false;
  }
});

// An empty value (as copied from .env.example) counts as unset.
const emptyAsUndefined = (value: unknown) => (value === "" ? undefined : value);

export const logLevelSchema = z.preprocess(
  emptyAsUndefined,
  z.enum(["trace", "debug", "info", "warn", "error", "fatal", "silent"]).default("info"),
) as z.ZodType<"trace" | "debug" | "info" | "warn" | "error" | "fatal" | "silent">;

export const secretSchema = z.string().min(1);
// Better Auth signs cookies with it; short secrets are guessable.
export const authSecretSchema = z.string().min(32);

export const httpUrlSchema = z.string().refine((value) => {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
});

export const optionalSlugSchema = z.preprocess(emptyAsUndefined, z.string().min(1).optional()) as z.ZodType<
  string | undefined
>;

// Bare lowercase hostname (no scheme, port or path), e.g. "admin.example.com".
export const optionalHostSchema = z.preprocess(
  emptyAsUndefined,
  z.string().regex(/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/).optional(),
) as z.ZodType<string | undefined>;

// Uncompressed P-256 public key, base64url (87 characters, as printed by `web-push generate-vapid-keys`).
export const optionalVapidKeySchema = z.preprocess(
  emptyAsUndefined,
  z.string().regex(/^[A-Za-z0-9_-]{87}$/).optional(),
) as z.ZodType<string | undefined>;

// Web Push private key: 32-byte P-256 scalar, base64url (43 characters).
export const optionalVapidPrivateKeySchema = z.preprocess(
  emptyAsUndefined,
  z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(),
) as z.ZodType<string | undefined>;

// Contact the push services can reach: "mailto:" address or https URL.
export const optionalVapidSubjectSchema = z.preprocess(
  emptyAsUndefined,
  z.string().regex(/^(mailto:\S+@\S+|https:\/\/\S+)$/).optional(),
) as z.ZodType<string | undefined>;

// Shared secret the scheduler sends as "Authorization: Bearer …" (Vercel Cron does it when CRON_SECRET is set).
export const optionalCronSecretSchema = z.preprocess(emptyAsUndefined, z.string().min(16).optional()) as z.ZodType<string | undefined>;

export function parseEnv<T>(key: string, value: unknown, schema: z.ZodType<T>): T {
  const result = schema.safeParse(value);
  // Zod issues can include input values; expose only the variable name.
  if (!result.success) throw new Error(`Invalid or missing environment variable: ${key}`);
  return result.data;
}
