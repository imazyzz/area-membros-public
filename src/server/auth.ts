import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { after } from "next/server";
import { jwt, twoFactor } from "better-auth/plugins";
import { and, desc, eq, notInArray } from "drizzle-orm";
import { getDb } from "@/db";
import * as schema from "@/db/schema";
import { isLocale, LOCALES, type Locale, t } from "@/i18n";
import { getAdminHost, getBetterAuthSecret, getBetterAuthUrl } from "@/lib/env";
import { logger } from "@/lib/logger";
import { sendPasswordEmail } from "@/server/email/send";
import { getProductByHost, getProductBySlug, isAdminHost, type Product } from "@/server/product";
import { mcpAuthPlugins } from "@/server/mcp/oauth";

export const MAX_SESSIONS = 2;
const RESET_PATHS = new Set(["/request-password-reset", "/forget-password"]);
// Shown by authenticator apps; the product name is unknown at config time.
export const APP_NAME = "Membros";

export type PasswordMailer = (args: {
  user: { id: string; email: string; name: string; locale: Locale };
  kind: "welcome" | "reset";
  link: string;
  host: string;
  /** Product the e-mail is about (purchase or admin), when the caller knows it. */
  productSlug?: string;
}) => Promise<void>;

// The admin host has no product: its password e-mails go out unbranded (no logo, neutral colors).
const adminMailProduct = (locale: Locale): Product => ({
  id: "", slug: "", name: t(locale, "admin.nav.label"), revision: 1, hosts: [], emailFrom: null, replyTo: null, popup: null,
  theme: { accent: "#18181b", background: "#ffffff", surface: "#ffffff", text: "#18181b", logoKey: "", faviconKey: "", headingFont: "inter" },
});

// Resolves the product by host; never logs the link (it carries the token) or the address.
// A product without hosts mails from the BETTER_AUTH_URL host: the caller's product brands it.
const productMailer: PasswordMailer = async ({ user, kind, link, host, productSlug }) => {
  const product =
    (isAdminHost(host) ? adminMailProduct(user.locale) : null) ??
    (await getProductByHost(host)) ??
    (productSlug && host === new URL(getBetterAuthUrl()).host ? await getProductBySlug(productSlug) : null);
  if (!product) {
    logger.error({ host }, "product_not_found");
    throw new Error("product_not_found");
  }
  await sendPasswordEmail({ user, kind, link, product, host });
};

let mailer: PasswordMailer = productMailer;
// userId -> product slug, set by sendAccessEmail and read once by sendResetPassword in the same process.
const productHints = new Map<string, string>();

export function setPasswordMailer(fn: PasswordMailer) {
  mailer = fn;
}

const schemeFor = (host: string) => (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ? "http" : "https");

function createAuth() {
  const db = getDb();
  return betterAuth({
    disabledPaths: ["/token"],
    secret: getBetterAuthSecret(),
    baseURL: getBetterAuthUrl(),
    database: drizzleAdapter(db, { provider: "pg", schema }),
    // Explicit: Better Auth skips origin/redirect checks when it detects a test env.
    advanced: {
      disableOriginCheck: false,
      // Keeps the detached mail promise alive after the response on serverless.
      backgroundTasks: {
        handler: (promise) => {
          try {
            after(promise);
          } catch {
            // Outside a request scope (scripts, tests): the promise just runs.
          }
        },
      },
    },
    // Brute-force guard, counted per IP in the database (memory would reset per serverless instance).
    // Enabled in production only (Better Auth default). Loose enough for many members behind one mobile carrier IP.
    rateLimit: {
      storage: "database",
      window: 60,
      max: 100,
      customRules: {
        "/oauth2/register": { window: 3600, max: 10 },
        "/oauth2/token": { window: 60, max: 30 },
        "/sign-in/email": { window: 60, max: 10 },
        "/two-factor/*": { window: 60, max: 10 },
        "/request-password-reset": { window: 300, max: 5 },
        "/forget-password": { window: 300, max: 5 },
        "/reset-password": { window: 300, max: 10 },
      },
    },
    trustedOrigins: async (request) => {
      const adminHost = getAdminHost();
      const origins = [new URL(getBetterAuthUrl()).origin];
      if (adminHost) origins.push(`https://${adminHost}`);
      if (process.env.NODE_ENV !== "production") origins.push("http://localhost:3000");
      // Context init (request is undefined) does not check origin/callbackURL: skip the DB query
      // so cold starts do not latch a rejected authContext promise across later requests.
      if (!request) return origins;
      const rows = await db.select({ hosts: schema.products.hosts }).from(schema.products);
      return [...origins, ...rows.flatMap((row) => row.hosts.map((h) => `https://${h}`))];
    },
    hooks: {
      // Admins set passwords with scripts/create-admin.ts: no self-service reset on ADMIN_HOST.
      // Server calls (sendAccessEmail) carry no Host header and pass.
      before: createAuthMiddleware(async (ctx) => {
        if (RESET_PATHS.has(ctx.path) && isAdminHost(ctx.headers?.get("host") ?? "")) throw new APIError("NOT_FOUND");
      }),
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      // Owner decision (2026-11-05): 6 for everyone; admins also need 2FA.
      minPasswordLength: 6,
      resetPasswordTokenExpiresIn: 86400,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url, token }) => {
        // callbackURL is the redirectTo already checked against trustedOrigins.
        const callback = new URL(new URL(url).searchParams.get("callbackURL") || "/redefinir-senha", getBetterAuthUrl());
        const kind = callback.pathname === "/definir-senha" ? "welcome" : "reset";
        // The callback types only core fields; the row carries the additional ones.
        const { locale: stored } = user as { locale?: unknown };
        const locale = isLocale(stored) ? stored : LOCALES[0];
        const productSlug = productHints.get(user.id);
        productHints.delete(user.id);
        // Better Auth runs this in the background (backgroundTasks), so the response time
        // does not reveal whether the e-mail exists; the promise must stay returned for after().
        return mailer({
          user: { id: user.id, email: user.email, name: user.name, locale },
          kind,
          link: `${callback.origin}${callback.pathname}?token=${token}`,
          host: callback.host,
          productSlug,
        }).catch((error: unknown) => {
          logger.error({ userId: user.id, kind, err: (error as Error).name }, "Password e-mail failed");
        });
      },
    },
    user: {
      additionalFields: {
        role: { type: "string", required: false, defaultValue: "member", input: false },
        locale: { type: "string", required: false, defaultValue: LOCALES[0], input: false },
        blockedAt: { type: "date", required: false, input: false },
      },
    },
    databaseHooks: {
      user: {
        update: {
          // The hook gets no user id, so it reads the caller from the endpoint session.
          // Admins must keep 2FA (requireAdmin depends on it): disabling fails closed without a caller.
          before: async (data, context) => {
            const userId = (context?.context as { session?: { user?: { id?: string } } } | undefined)?.session?.user?.id;
            if (data.twoFactorEnabled === true) {
              // Turning 2FA on: drop every session made with the password alone. The plugin
              // creates the new (2FA) session right after this update and sets its cookie.
              if (userId) await db.delete(schema.session).where(eq(schema.session.userId, userId));
              return;
            }
            if (data.twoFactorEnabled !== false) return;
            const [row] = userId
              ? await db.select({ role: schema.user.role }).from(schema.user).where(eq(schema.user.id, userId))
              : [];
            if (!row || row.role === "admin") {
              throw new APIError("FORBIDDEN", { message: "Admins must keep 2FA", code: "ADMIN_2FA_REQUIRED" });
            }
          },
        },
      },
      session: {
        create: {
          before: async (session, context) => {
            const [row] = await db
              .select({ blockedAt: schema.user.blockedAt, role: schema.user.role })
              .from(schema.user)
              .where(eq(schema.user.id, session.userId));
            if (!row || row.blockedAt) throw new APIError("FORBIDDEN", { message: "Account blocked", code: "ACCOUNT_BLOCKED" });
            // The admin host signs in admins only; anyone else gets the generic sign-in error there.
            if (row.role !== "admin" && isAdminHost(context?.headers?.get("host") ?? "")) {
              throw new APIError("FORBIDDEN", { message: "Admins only", code: "ADMIN_ONLY" });
            }
          },
          after: async (session, context) => {
            // 2FA password step creates a temporary session that is deleted right after; pruning
            // then would drop a real one. The TOTP step creates the final session and prunes.
            // shortcut: trusted-device 2FA sign-ins also skip pruning, revisit if trustDevice is enabled.
            if (context?.path?.startsWith("/sign-in")) {
              const [owner] = await db
                .select({ on: schema.user.twoFactorEnabled })
                .from(schema.user)
                .where(eq(schema.user.id, session.userId));
              if (owner?.on) return;
            }
            const keep = db
              .select({ id: schema.session.id })
              .from(schema.session)
              .where(eq(schema.session.userId, session.userId))
              .orderBy(desc(schema.session.createdAt))
              .limit(MAX_SESSIONS);
            await db
              .delete(schema.session)
              .where(and(eq(schema.session.userId, session.userId), notInArray(schema.session.id, keep)));
          },
        },
      },
    },
    plugins: [twoFactor({ issuer: APP_NAME }), jwt({ disableSettingJwtHeader: true }), ...mcpAuthPlugins(), nextCookies()],
  });
}

let auth: ReturnType<typeof createAuth> | undefined;

// Lazy so importing this module never reads env or opens the DB (build runs without .env.local).
export function getAuth() {
  auth ??= createAuth();
  return auth;
}

export async function sendAccessEmail(userId: string, kind: "welcome" | "reset", host: string, productSlug?: string): Promise<void> {
  const [row] = await getDb().select({ email: schema.user.email }).from(schema.user).where(eq(schema.user.id, userId));
  if (!row) throw new Error("sendAccessEmail: user not found");
  const path = kind === "welcome" ? "definir-senha" : "redefinir-senha";
  if (productSlug) productHints.set(userId, productSlug);
  try {
    await getAuth().api.requestPasswordReset({ body: { email: row.email, redirectTo: `${schemeFor(host)}://${host}/${path}` } });
  } finally {
    productHints.delete(userId);
  }
}
