"use server";

import { createHmac, randomUUID } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import * as s from "@/db/schema";
import type { MessageKey } from "@/i18n";
import { getBetterAuthUrl, getCaktoWebhookSecret } from "@/lib/env";
import { adminAction } from "./action";
import { audit } from "./audit";

export type TestStep = { step: MessageKey; ok: boolean; detail: string };
type Data = Record<string, unknown>;

/** `ana@x.com` → `ana+cakto-teste@x.com`: the admin's own inbox gets the test e-mails. */
const testEmail = (email: string) => {
  const [local = "", domain = ""] = email.toLowerCase().split("@");
  return `${local.split("+")[0]}+cakto-teste@${domain}`;
};

/**
 * Fires signed Cakto-shaped webhooks at our own endpoint and checks what each one changed.
 * The buyer is a plus-address of the admin; the previous run's test buyer is deleted first.
 */
export const runWebhookTest = adminAction(
  z.object({ externalOfferId: z.string().trim().min(1).max(100) }),
  async ({ externalOfferId }, { admin }): Promise<{ ok: true; steps: TestStep[]; email: string } | { error: MessageKey }> => {
    const db = getDb();
    const [offer] = await db
      .select({ offerableId: s.gatewayOffers.offerableId, kind: s.offerables.kind })
      .from(s.gatewayOffers)
      .innerJoin(s.offerables, eq(s.offerables.id, s.gatewayOffers.offerableId))
      .where(and(eq(s.gatewayOffers.gateway, "cakto"), eq(s.gatewayOffers.externalOfferId, externalOfferId)));
    if (!offer) return { error: "webhookTest.notLinked" };
    let secret: string;
    try {
      secret = getCaktoWebhookSecret();
    } catch {
      return { error: "webhookTest.noSecret" };
    }
    const email = testEmail(admin.user.email);
    if (email === admin.user.email.toLowerCase()) return { error: "admin.invalidInput" };
    await db.delete(s.user).where(and(eq(s.user.email, email), ne(s.user.role, "admin")));

    const url = new URL("/api/webhooks/cakto", getBetterAuthUrl());
    const now = new Date();
    const post = async (event: string, data: Data, sign = true) => {
      const body = JSON.stringify({ event, data });
      const ts = String(Math.floor(Date.now() / 1000));
      const sig = createHmac("sha256", sign ? secret : "wrong-secret").update(`${ts}.${body}`).digest("hex");
      try {
        const res = await fetch(url, {
          method: "POST", body, signal: AbortSignal.timeout(15_000),
          headers: { "content-type": "application/json", "x-cakto-timestamp": ts, "x-cakto-signature": `v1=${sig}` },
        });
        return res.status;
      } catch {
        return 0;
      }
    };
    const order = (id: string, extra: Data = {}): Data => ({
      id, amount: 1, baseAmount: 1, currency: "BRL", customer: { email, name: "Teste Cakto" },
      offer: { id: externalOfferId }, createdAt: now.toISOString(), paidAt: now.toISOString(), ...extra,
    });
    const logged = async (event: string, id: string) => {
      const [row] = await db.select({ status: s.webhookEvents.status, error: s.webhookEvents.error }).from(s.webhookEvents)
        .where(and(eq(s.webhookEvents.gateway, "cakto"), eq(s.webhookEvents.externalId, `${event}:${id}:`)));
      return row;
    };
    const buyer = async () => (await db.select().from(s.user).where(eq(s.user.email, email)))[0];
    const grants = async (tx: string) => {
      const u = await buyer();
      return u ? db.select().from(s.entitlements).where(and(eq(s.entitlements.userId, u.id), eq(s.entitlements.transactionRef, tx))) : [];
    };
    const subStatus = async (externalId: string) =>
      (await db.select({ status: s.subscriptions.status }).from(s.subscriptions).where(eq(s.subscriptions.externalId, externalId)))[0]?.status;

    const steps: TestStep[] = [];
    /** Sends one event, then `check` reads the database; detail shows what came back when it fails. */
    const step = async (key: MessageKey, event: string, data: Data, check: () => Promise<boolean>) => {
      const status = await post(event, data);
      const row = await logged(event, String(data.id));
      const ok = status === 200 && row?.status === "ok" && (await check());
      steps.push({ step: key, ok, detail: `HTTP ${status || "—"} · ${row ? `${row.status}${row.error ? `: ${row.error}` : ""}` : "no_event"}` });
      return ok;
    };

    const tx1 = `teste-${randomUUID()}`;
    const subId = `teste-${randomUUID()}`;
    const isSub = offer.kind === "subscription";
    const next = new Date(now.getTime() + 30 * 86_400_000).toISOString();
    const purchase = order(tx1, isSub ? { subscription: { id: subId, next_payment_date: next } } : {});

    const bad = await post("purchase_approved", order(`teste-${randomUUID()}`), false);
    steps.push({ step: "webhookTest.signature", ok: bad === 401, detail: `HTTP ${bad || "—"}` });
    if (await step("webhookTest.purchase", "purchase_approved", purchase, async () => (await grants(tx1)).some((e) => e.status === "active"))) {
      const again = await post("purchase_approved", purchase);
      const count = (await grants(tx1)).length;
      steps.push({ step: "webhookTest.duplicate", ok: again === 200 && count === 1, detail: `HTTP ${again || "—"} · ${count}` });
      if (isSub) {
        const sub = { ...purchase, subscription: { id: subId, next_payment_date: next } };
        await step("webhookTest.late", "subscription_late", sub, async () => (await subStatus(subId)) === "past_due");
        await step("webhookTest.renewed", "subscription_renewed", sub, async () => (await subStatus(subId)) === "active");
        // Canceled before the refund: a refund of a live subscription would also cancel it at Cakto (fake id).
        await step("webhookTest.canceled", "subscription_canceled", { ...sub, canceledAt: now.toISOString() }, async () => (await subStatus(subId)) === "canceled");
      }
      await step("webhookTest.refund", "refund", order(tx1), async () => (await grants(tx1)).every((e) => e.status === "revoked"));
      const tx2 = `teste-${randomUUID()}`;
      if (await step("webhookTest.purchase2", "purchase_approved", order(tx2), async () => (await grants(tx2)).some((e) => e.status === "active"))) {
        await step("webhookTest.chargeback", "chargeback", order(tx2), async () => Boolean((await buyer())?.blockedAt));
      }
    }
    await audit(admin.user.id, "run_webhook_test", null, { externalOfferId, passed: steps.filter((x) => x.ok).length, total: steps.length });
    return { ok: true, steps, email };
  },
);
