import "server-only";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getDb } from "@/db";
import { session as sessions, user as users } from "@/db/schema";
import { isLocale, type Locale } from "@/i18n";
import { getAdminHost } from "@/lib/env";
import { getAuth } from "./auth";
import { currentProduct, onAdminHost, type Product } from "./product";

export type Member = { user: typeof users.$inferSelect; session: typeof sessions.$inferSelect };

// Role and block state always come from the DB row, never from the session payload or the client.
async function readMember(): Promise<Member | "blocked" | null> {
  const found = await getAuth().api.getSession({ headers: await headers() });
  if (!found) return null;
  const db = getDb();
  const [user] = await db.select().from(users).where(eq(users.id, found.user.id));
  const [session] = await db.select().from(sessions).where(eq(sessions.id, found.session.id));
  if (!user || !session) return null;
  if (user.blockedAt) {
    await db.delete(sessions).where(eq(sessions.id, session.id));
    return "blocked";
  }
  return { user, session };
}

/** `locale` is the validated `user.locale`; an unknown value gives 404, never another language. */
export async function requireMember(): Promise<Member & { product: Product; locale: Locale }> {
  const member = await readMember();
  if (member === "blocked") redirect("/entrar?bloqueado=1");
  if (!member) redirect("/entrar");
  // The admin host has no product: signed-in users land on the admin (404 there for non-admins).
  if (await onAdminHost()) redirect("/admin");
  const { locale } = member.user;
  if (!isLocale(locale)) notFound();
  return { ...member, locale, product: await currentProduct() };
}

/** For API routes: same checks, no redirect. */
export async function getMember(): Promise<Member | null> {
  const member = await readMember();
  return member === "blocked" ? null : member;
}

/** `setup`: only for the admin 2FA page and layout, so an admin without 2FA can turn it on there. */
export async function requireAdmin({ setup = false } = {}): Promise<Member> {
  // With ADMIN_HOST set, the admin exists on that host only.
  if (getAdminHost() && !(await onAdminHost())) notFound();
  const member = await getMember();
  if (member?.user.role !== "admin") notFound();
  if (!setup && !member.user.twoFactorEnabled) redirect("/admin/seguranca");
  return member;
}
