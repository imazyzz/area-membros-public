"use server";

import { and, desc, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { account, entitlements, modules, offerables, products, user } from "@/db/schema";
import { isLocale, type MessageKey } from "@/i18n";
import { getBetterAuthUrl } from "@/lib/env";
import { sendAccessEmail } from "@/server/auth";
import { grantByAdmin, newUserRow, normalizeEmail, productHost, revokeEntitlement } from "@/server/commerce";
import { adminAction } from "./action";
import { audit } from "./audit";

type Result = { ok: true } | { error: MessageKey };

const locale = z.string().refine(isLocale);
const ids = z.array(z.uuid()).max(50);
const reason = z.string().trim().min(3).max(200);
// <input type="date"> value, read as UTC midnight.
const startedAt = z.iso.date().transform((d) => new Date(`${d}T00:00:00Z`)).optional();

const done = (path: string): Result => {
  revalidatePath(path);
  return { ok: true };
};

async function idsExist(table: typeof offerables | typeof modules, wanted: string[]) {
  if (!wanted.length) return true;
  const rows = await getDb().select({ id: table.id }).from(table).where(inArray(table.id, wanted));
  return rows.length === new Set(wanted).size;
}

/** Host and slug of the product the person bought most recently; any product when none. */
async function hostFor(userId: string): Promise<[host: string, productSlug?: string]> {
  const db = getDb();
  const [row] = await db
    .select({ product: products })
    .from(entitlements)
    .innerJoin(offerables, eq(offerables.id, entitlements.offerableId))
    .innerJoin(products, eq(products.id, offerables.productId))
    .where(eq(entitlements.userId, userId))
    .orderBy(desc(entitlements.startedAt))
    .limit(1);
  const [any] = row ? [row.product] : await db.select().from(products).limit(1);
  return any ? [productHost(any), any.slug] : [new URL(getBetterAuthUrl()).host];
}

export const createPerson = adminAction(
  z.object({ email: z.string().trim().pipe(z.email()), name: z.string().trim().min(1).max(120), locale, offerableIds: ids.min(1), startedAt }),
  async (input, { admin }): Promise<Result & { userId?: string }> => {
    const email = normalizeEmail(input.email);
    const db = getDb();
    if ((await db.select({ id: user.id }).from(user).where(eq(user.email, email)))[0]) return { error: "person.exists" };
    if (!(await idsExist(offerables, input.offerableIds))) return { error: "person.notFound" };
    const row = newUserRow({ email, name: input.name, locale: input.locale });
    await db.transaction(async (tx) => {
      await tx.insert(user).values(row);
      await audit(admin.user.id, "create_person", row.id, { locale: input.locale }, tx);
    });
    await grantByAdmin({ actorId: admin.user.id, userId: row.id, offerableIds: input.offerableIds, moduleIds: [], startedAt: input.startedAt });
    await sendAccessEmail(row.id, "welcome", ...(await hostFor(row.id)));
    revalidatePath("/admin/pessoas");
    return { ok: true, userId: row.id };
  },
);

export const grantAccess = adminAction(
  z.object({ userId: z.string().min(1), offerableIds: ids, moduleIds: ids }),
  async (input, { admin }): Promise<Result> => {
    const [found] = await getDb().select({ id: user.id }).from(user).where(eq(user.id, input.userId));
    if (!found || !(await idsExist(offerables, input.offerableIds)) || !(await idsExist(modules, input.moduleIds))) return { error: "person.notFound" };
    await grantByAdmin({ actorId: admin.user.id, ...input });
    return done(`/admin/pessoas/${input.userId}`);
  },
);

export const revokeAccess = adminAction(
  z.object({ entitlementId: z.uuid(), reason }),
  async (input, { admin }): Promise<Result> => {
    const [row] = await getDb().select({ userId: entitlements.userId }).from(entitlements).where(eq(entitlements.id, input.entitlementId));
    if (!row) return { error: "person.notFound" };
    await revokeEntitlement({ actorId: admin.user.id, ...input });
    return done(`/admin/pessoas/${row.userId}`);
  },
);

export const setLocale = adminAction(
  z.object({ userId: z.string().min(1), locale }),
  async (input, { admin }): Promise<Result> => {
    const ok = await getDb().transaction(async (tx) => {
      const [row] = await tx.select({ locale: user.locale }).from(user).where(eq(user.id, input.userId));
      if (!row) return false;
      await tx.update(user).set({ locale: input.locale }).where(eq(user.id, input.userId));
      await audit(admin.user.id, "set_locale", input.userId, { from: row.locale, to: input.locale }, tx);
      return true;
    });
    return ok ? done(`/admin/pessoas/${input.userId}`) : { error: "person.notFound" };
  },
);

export const resendAccessEmail = adminAction(
  z.object({ userId: z.string().min(1) }),
  async (input, { admin }): Promise<Result> => {
    const db = getDb();
    const [found] = await db.select({ id: user.id }).from(user).where(eq(user.id, input.userId));
    if (!found) return { error: "person.notFound" };
    const [cred] = await db
      .select({ id: account.id })
      .from(account)
      .where(and(eq(account.userId, input.userId), eq(account.providerId, "credential")));
    const kind = cred ? "reset" : "welcome";
    await sendAccessEmail(input.userId, kind, ...(await hostFor(input.userId)));
    await audit(admin.user.id, "resend_access_email", input.userId, { kind });
    return { ok: true };
  },
);

export const unblockUser = adminAction(
  z.object({ userId: z.string().min(1) }),
  async (input, { admin }): Promise<Result> => {
    const ok = await getDb().transaction(async (tx) => {
      const [row] = await tx.select({ reason: user.blockedReason }).from(user).where(eq(user.id, input.userId));
      if (!row) return false;
      await tx.update(user).set({ blockedAt: null, blockedReason: null }).where(eq(user.id, input.userId));
      await audit(admin.user.id, "unblock", input.userId, { previousReason: row.reason }, tx);
      return true;
    });
    return ok ? done(`/admin/pessoas/${input.userId}`) : { error: "person.notFound" };
  },
);

export type { Result as PeopleResult };
