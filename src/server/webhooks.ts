import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, lt } from "drizzle-orm";
import { getDb } from "@/db";
import { webhookEvents } from "@/db/schema";
import { logger } from "@/lib/logger";
import { processInternalEvent, type ProcessResult } from "@/server/commerce";
import { getAdapter, type TranslatedEvent } from "@/server/gateways";

const STUCK_MS = 60_000;
export const MAX_BODY_BYTES = 1_000_000;

type Deps = { after?: (fn: () => Promise<void>) => void; now?: number };

function parse(rawBody: string): Record<string, unknown> | null {
  try {
    const j: unknown = JSON.parse(rawBody);
    return j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Per-item payload to store: the body without `secret`, `data` narrowed to the item's element. */
function payloadFor(body: Record<string, unknown> | null, rawBody: string, i: number): Record<string, unknown> {
  if (!body) return { raw: rawBody.slice(0, 2000) };
  const rest = { ...body };
  delete rest.secret;
  return Array.isArray(rest.data) ? { ...rest, data: rest.data[i] } : rest;
}

async function finish(id: string, gateway: string, eventType: string, r: ProcessResult | { status: "ignored" }) {
  await getDb()
    .update(webhookEvents)
    .set({ status: r.status, error: r.status === "error" ? r.error : null, processedAt: new Date() })
    .where(eq(webhookEvents.id, id));
  logger.info({ gateway, eventType, status: r.status }, "webhook processed");
}

async function run(id: string, gateway: string, item: TranslatedEvent, deps: Deps): Promise<ProcessResult | { status: "ignored" }> {
  let r: ProcessResult | { status: "ignored" };
  try {
    if (item.error) r = { status: "error", error: item.error };
    else if (!item.event) r = { status: "ignored" };
    else r = await processInternalEvent(item.event, { after: deps.after });
  } catch (err) {
    r = { status: "error", error: (err instanceof Error ? err.message : String(err)).slice(0, 500) };
  }
  try {
    await finish(id, gateway, item.eventType, r);
  } catch {
    // row stays 'received' and is picked up by the next delivery after STUCK_MS
    logger.error({ gateway, eventType: item.eventType }, "webhook finish failed");
  }
  return r;
}

export async function handleWebhook(
  gateway: string,
  rawBody: string,
  headers: Headers,
  deps: Deps = {},
): Promise<{ status: 200 | 401 | 404 | 413 }> {
  const adapter = getAdapter(gateway);
  if (!adapter) return { status: 404 };
  if (rawBody.length > MAX_BODY_BYTES) return { status: 413 };
  const db = getDb();
  if (!adapter.verify({ rawBody, headers }, deps.now)) {
    const ev = parse(rawBody)?.event;
    const eventType = typeof ev === "string" && ev ? ev.slice(0, 100) : "unknown";
    // unauthenticated: store a bounded raw snippet only, with the body's real `secret` value redacted
    const raw = rawBody.replace(/"secret"\s*:\s*"[^"]*"/g, '"secret":"***"').slice(0, 2000);
    await db.insert(webhookEvents).values({
      gateway, externalId: `invalid:${randomUUID()}`, eventType, payload: { raw },
      status: "error", error: "invalid_signature", processedAt: new Date(),
    });
    logger.warn({ gateway, eventType, status: "error" }, "webhook invalid signature");
    return { status: 401 };
  }
  const body = parse(rawBody);
  const items = adapter.translate(rawBody, new Date(deps.now ?? Date.now()));
  for (const [i, item] of items.entries()) {
    const [row] = await db
      .insert(webhookEvents)
      .values({ gateway, externalId: item.externalId, eventType: item.eventType, payload: payloadFor(body, rawBody, i) })
      .onConflictDoNothing({ target: [webhookEvents.gateway, webhookEvents.externalId] })
      .returning({ id: webhookEvents.id });
    if (row) {
      await run(row.id, gateway, item, deps);
      continue;
    }
    // Duplicate: re-run only a row stuck in 'received' (crash between insert and update); atomic claim.
    const now = deps.now ?? Date.now();
    const [claimed] = await db
      .update(webhookEvents)
      .set({ receivedAt: new Date(now) })
      .where(and(
        eq(webhookEvents.gateway, gateway), eq(webhookEvents.externalId, item.externalId),
        eq(webhookEvents.status, "received"), lt(webhookEvents.receivedAt, new Date(now - STUCK_MS)),
      ))
      .returning({ id: webhookEvents.id });
    if (claimed) await run(claimed.id, gateway, item, deps);
  }
  return { status: 200 };
}

/** Re-runs a stored event (admin). No `after` by default, so e-mails run inline. Signature was checked at receipt; effects are idempotent in commerce. */
export async function reprocessWebhook(eventId: string, deps: Deps = {}): Promise<ProcessResult> {
  const [row] = await getDb().select().from(webhookEvents).where(eq(webhookEvents.id, eventId));
  if (!row) return { status: "error", error: "not_found" };
  const adapter = getAdapter(row.gateway);
  if (!adapter || row.error === "invalid_signature") return { status: "error", error: "not_reprocessable" };
  const item = adapter.translate(JSON.stringify(row.payload), row.receivedAt)[0];
  if (!item) return { status: "error", error: "not_reprocessable" };
  const r = await run(row.id, row.gateway, item, deps);
  return r.status === "ignored" ? { status: "ok" } : r;
}
