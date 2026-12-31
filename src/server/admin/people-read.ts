import "server-only";
import { desc, eq, ilike, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { accessLogs, entitlements, modules, offerables, subscriptions, user, webhookEvents } from "@/db/schema";
import { normalizeEmail } from "@/server/commerce";

const MIN_QUERY = 2;
const escapeLike = (s: string) => s.replace(/[\\%_]/g, "\\$&");

/** Page read: caller (the page) has already run requireAdmin(). Empty lists the newest; 1 char returns []. */
export async function searchPeople(q: string) {
  const term = q.trim();
  if (term && term.length < MIN_QUERY) return [];
  const pattern = `%${escapeLike(term)}%`;
  return getDb()
    .select({ id: user.id, name: user.name, email: user.email, blockedAt: user.blockedAt, createdAt: user.createdAt })
    .from(user)
    .where(term ? or(ilike(user.email, pattern), ilike(user.name, pattern)) : undefined)
    .orderBy(desc(user.createdAt))
    .limit(50);
}

export async function listOfferables() {
  return getDb().select({ id: offerables.id, name: offerables.name }).from(offerables).orderBy(offerables.name);
}

export async function listModules() {
  const rows = await getDb().select({ id: modules.id, slug: modules.slug, title: modules.title }).from(modules).orderBy(modules.position);
  return rows.map((m) => ({ id: m.id, name: m.title["pt-BR"] || m.slug }));
}

export async function getPerson(id: string) {
  const db = getDb();
  const [person] = await db.select().from(user).where(eq(user.id, id));
  if (!person) return null;
  const [ents, subs, logs, events] = await Promise.all([
    db
      .select({
        id: entitlements.id, source: entitlements.source, status: entitlements.status, startedAt: entitlements.startedAt,
        transactionRef: entitlements.transactionRef, revokeReason: entitlements.revokeReason,
        offerable: offerables.name, moduleSlug: modules.slug, moduleTitle: modules.title,
      })
      .from(entitlements)
      .leftJoin(offerables, eq(offerables.id, entitlements.offerableId))
      .leftJoin(modules, eq(modules.id, entitlements.moduleId))
      .where(eq(entitlements.userId, id))
      .orderBy(desc(entitlements.startedAt)),
    db
      .select({
        id: subscriptions.id, status: subscriptions.status, amountCents: subscriptions.amountCents, currency: subscriptions.currency,
        nextChargeAt: subscriptions.nextChargeAt, accessUntil: subscriptions.accessUntil, offerable: offerables.name,
      })
      .from(subscriptions)
      .innerJoin(offerables, eq(offerables.id, subscriptions.offerableId))
      .where(eq(subscriptions.userId, id))
      .orderBy(desc(subscriptions.startedAt)),
    db.select().from(accessLogs).where(eq(accessLogs.userId, id)).orderBy(desc(accessLogs.createdAt)).limit(100),
    // shortcut: matches Cakto's payload shape (data.customer.email); other gateways need their own path, add when one ships.
    db
      .select({ id: webhookEvents.id, gateway: webhookEvents.gateway, eventType: webhookEvents.eventType, status: webhookEvents.status, receivedAt: webhookEvents.receivedAt })
      .from(webhookEvents)
      .where(sql`${webhookEvents.payload}->'data'->'customer'->>'email' ilike ${escapeLike(normalizeEmail(person.email))}`)
      .orderBy(desc(webhookEvents.receivedAt))
      .limit(50),
  ]);
  return {
    person,
    entitlements: ents.map(({ moduleSlug, moduleTitle, offerable, ...e }) => ({
      ...e,
      name: offerable ?? (moduleTitle?.["pt-BR"] || moduleSlug || "—"),
    })),
    subscriptions: subs,
    accessLogs: logs,
    webhookEvents: events,
  };
}
