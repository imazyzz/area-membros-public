import "server-only";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { products, user } from "@/db/schema";
import { isLocale, LOCALES } from "@/i18n";
import { getBetterAuthUrl, getEmailFrom } from "@/lib/env";
import { logger } from "@/lib/logger";
import { sendAccessEmail } from "@/server/auth";
import { sendEmail } from "@/server/email/send";
import { renderEmail } from "@/server/email/templates";
import type { Task } from "./events";

export const normalizeEmail = (s: string) => s.trim().toLowerCase();

/** Row for a buyer without password: Better Auth's resetPassword creates the credential account on first use. */
export const newUserRow = (a: { email: string; name: string; locale: string }) => ({
  id: crypto.randomUUID(),
  email: normalizeEmail(a.email),
  emailVerified: false,
  locale: a.locale,
  name: a.name.trim() || (normalizeEmail(a.email).split("@")[0] ?? a.email),
});

type Product = typeof products.$inferSelect;
export const productHost = (product: Product) => product.hosts[0] ?? new URL(getBetterAuthUrl()).host;

/** Welcome (password link) for a new user, new_content otherwise. Errors are logged, never thrown. */
export function purchaseEmail(kind: "welcome" | "new_content", userId: string, product: Product): Task {
  return async () => {
    try {
      const host = productHost(product);
      if (kind === "welcome") return await sendAccessEmail(userId, "welcome", host, product.slug);
      const [row] = await getDb().select().from(user).where(eq(user.id, userId));
      if (!row) throw new Error("user_not_found");
      const locale = isLocale(row.locale) ? row.locale : LOCALES[0];
      const rendered = renderEmail("new_content", { locale, product, link: `https://${host}/`, name: row.name, host });
      await sendEmail(row.email, rendered, product.emailFrom ?? getEmailFrom(), product.replyTo);
    } catch (error) {
      logger.error({ userId, kind, err: (error as Error).name }, "Purchase e-mail failed");
    }
  };
}
