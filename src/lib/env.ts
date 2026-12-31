import "server-only";
import {
  authSecretSchema, databaseUrlSchema, httpUrlSchema, logLevelSchema, optionalHostSchema, optionalSlugSchema,
  optionalCronSecretSchema, optionalVapidKeySchema, optionalVapidPrivateKeySchema, optionalVapidSubjectSchema, parseEnv, secretSchema,
} from "./env-schema";

// One getter per variable, read lazily so builds and tests need no credentials.
export const getDatabaseUrl = () => parseEnv("DATABASE_URL", process.env.DATABASE_URL, databaseUrlSchema);
export const getLogLevel = () => parseEnv("LOG_LEVEL", process.env.LOG_LEVEL, logLevelSchema);
export const getBetterAuthSecret = () => parseEnv("BETTER_AUTH_SECRET", process.env.BETTER_AUTH_SECRET, authSecretSchema);
export const getBetterAuthUrl = () => parseEnv("BETTER_AUTH_URL", process.env.BETTER_AUTH_URL, httpUrlSchema);
export const getCaktoWebhookSecret = () => parseEnv("CAKTO_WEBHOOK_SECRET", process.env.CAKTO_WEBHOOK_SECRET, secretSchema);
export const getCaktoClientId = () => parseEnv("CAKTO_CLIENT_ID", process.env.CAKTO_CLIENT_ID, secretSchema);
export const getCaktoClientSecret = () => parseEnv("CAKTO_CLIENT_SECRET", process.env.CAKTO_CLIENT_SECRET, secretSchema);
export const getR2AccountId = () => parseEnv("R2_ACCOUNT_ID", process.env.R2_ACCOUNT_ID, secretSchema);
// Single private bucket (one folder per product slug) and its Object Read & Write token.
export const getR2Bucket = () => parseEnv("R2_BRAND_BUCKET", process.env.R2_BRAND_BUCKET, secretSchema);
export const getR2AccessKeyId = () => parseEnv("R2_BRAND_ACCESS_KEY_ID", process.env.R2_BRAND_ACCESS_KEY_ID, secretSchema);
export const getR2SecretAccessKey = () => parseEnv("R2_BRAND_SECRET_ACCESS_KEY", process.env.R2_BRAND_SECRET_ACCESS_KEY, secretSchema);
export const getResendApiKey = () => parseEnv("RESEND_API_KEY", process.env.RESEND_API_KEY, secretSchema);
export const getEmailFrom = () => parseEnv("EMAIL_FROM", process.env.EMAIL_FROM, secretSchema);
// Host that serves only the admin (no product theme there; /admin 404s on every other host). Unset: /admin on any host.
export const getAdminHost = () => parseEnv("ADMIN_HOST", process.env.ADMIN_HOST, optionalHostSchema);
// Dev only: forces the product when the hostname does not map to one.
export const getDevProductSlug = () => parseEnv("DEV_PRODUCT_SLUG", process.env.DEV_PRODUCT_SLUG, optionalSlugSchema);
// Web Push application server key (public half); unset hides the "enable notifications" prompt.
export const getVapidPublicKey = () => parseEnv("VAPID_PUBLIC_KEY", process.env.VAPID_PUBLIC_KEY, optionalVapidKeySchema);
// Web Push signing key and contact; with the public key, all three are needed to send.
export const getVapidPrivateKey = () => parseEnv("VAPID_PRIVATE_KEY", process.env.VAPID_PRIVATE_KEY, optionalVapidPrivateKeySchema);
export const getVapidSubject = () => parseEnv("VAPID_SUBJECT", process.env.VAPID_SUBJECT, optionalVapidSubjectSchema);
// Protects the scheduled jobs under /api/cron; unset disables them (401).
export const getCronSecret = () => parseEnv("CRON_SECRET", process.env.CRON_SECRET, optionalCronSecretSchema);
