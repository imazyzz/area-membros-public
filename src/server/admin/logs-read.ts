import "server-only";
import { and, count, desc, eq, gt, lt, notExists } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb } from "@/db";
import { account, auditLog, entitlements, user, webhookEvents } from "@/db/schema";

const DAY_MS = 86_400_000;

/** webhook_events with status 'error' received in the 24 h before `now`. */
export async function countRecentWebhookErrors(now: Date): Promise<number> {
  const [row] = await getDb()
    .select({ n: count() })
    .from(webhookEvents)
    .where(and(eq(webhookEvents.status, "error"), gt(webhookEvents.receivedAt, new Date(now.getTime() - DAY_MS))));
  return row?.n ?? 0;
}

export const PAGE_SIZE = 50;

const HOUR_MS = 3_600_000;

/** People with an active entitlement, no password yet, created over 1 h before `now`: the welcome e-mail likely failed.
 * shortcut: capped at PAGE_SIZE rows (the admin counter reads the cap as "50"), paginate if it ever fills. */
export async function listBuyersWithoutPassword(now: Date) {
  const db = getDb();
  return db
    .selectDistinct({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .innerJoin(entitlements, and(eq(entitlements.userId, user.id), eq(entitlements.status, "active")))
    .where(and(
      lt(user.createdAt, new Date(now.getTime() - HOUR_MS)),
      notExists(db.select({ id: account.id }).from(account).where(and(eq(account.userId, user.id), eq(account.providerId, "credential")))),
    ))
    .orderBy(user.name, user.id)
    .limit(PAGE_SIZE);
}

const MAX_PAGE = 1000;
const STUCK_MS = 5 * 60_000;
export const WEBHOOK_STATUSES = ["received", "error", "ignored", "ok"] as const;
const SECRET_KEYS = new Set(["secret", "token", "password", "client_secret"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const clampPage = (p: number) => (Number.isInteger(p) ? Math.min(Math.max(p, 1), MAX_PAGE) : 1);

/** Pure. Defense in depth: replaces values of secret-like keys at any depth with "***" before display. */
export function maskSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(maskSecrets);
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET_KEYS.has(k.toLowerCase()) ? "***" : maskSecrets(v)]));
  return value;
}

/** 'received' rows older than 5 min: the processor died mid-event. */
export async function countStuckWebhooks(now: Date): Promise<number> {
  const [row] = await getDb()
    .select({ n: count() })
    .from(webhookEvents)
    .where(and(eq(webhookEvents.status, "received"), lt(webhookEvents.receivedAt, new Date(now.getTime() - STUCK_MS))));
  return row?.n ?? 0;
}

/** Page read (caller ran requireAdmin()). `status` outside the whitelist means "all"; `page` is clamped to 1..1000. */
export async function listWebhookEvents(p: { status?: string; page: number }) {
  const page = clampPage(p.page);
  const status = WEBHOOK_STATUSES.find((s) => s === p.status);
  const rows = await getDb()
    .select({
      id: webhookEvents.id, gateway: webhookEvents.gateway, eventType: webhookEvents.eventType,
      status: webhookEvents.status, error: webhookEvents.error, receivedAt: webhookEvents.receivedAt,
    })
    .from(webhookEvents)
    .where(status ? eq(webhookEvents.status, status) : undefined)
    .orderBy(desc(webhookEvents.receivedAt), desc(webhookEvents.id))
    .limit(PAGE_SIZE + 1)
    .offset((page - 1) * PAGE_SIZE);
  const now = Date.now();
  return {
    rows: rows.slice(0, PAGE_SIZE).map((r) => ({ ...r, stuck: r.status === "received" && now - r.receivedAt.getTime() > STUCK_MS })),
    page, status, hasNext: rows.length > PAGE_SIZE,
  };
}

export async function getWebhookEvent(id: string) {
  if (!UUID.test(id)) return null;
  const [row] = await getDb().select().from(webhookEvents).where(eq(webhookEvents.id, id));
  return row ? { ...row, payload: maskSecrets(row.payload) } : null;
}

export async function listAudit(p: { page: number }) {
  const page = clampPage(p.page);
  const actor = alias(user, "actor");
  const target = alias(user, "target");
  const rows = await getDb()
    .select({
      id: auditLog.id, action: auditLog.action, details: auditLog.details, createdAt: auditLog.createdAt,
      targetUserId: auditLog.targetUserId, actorEmail: actor.email, targetEmail: target.email,
    })
    .from(auditLog)
    .leftJoin(actor, eq(actor.id, auditLog.actorId))
    .leftJoin(target, eq(target.id, auditLog.targetUserId))
    .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
    .limit(PAGE_SIZE + 1)
    .offset((page - 1) * PAGE_SIZE);
  return { rows: rows.slice(0, PAGE_SIZE), page, hasNext: rows.length > PAGE_SIZE };
}
