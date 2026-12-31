import { sql } from "drizzle-orm";
import { char, check, index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { modules, offerables } from "./catalog";

export const gatewayOffers = pgTable(
  "gateway_offers",
  {
    gateway: text("gateway").notNull(),
    externalOfferId: text("external_offer_id").notNull(),
    offerableId: uuid("offerable_id").notNull().references(() => offerables.id, { onDelete: "cascade" }),
    locale: text("locale").notNull(),
    checkoutUrl: text("checkout_url").notNull(),
  },
  (t) => [unique("gateway_offers_gateway_external_unique").on(t.gateway, t.externalOfferId)],
);

export const entitlements = pgTable(
  "entitlements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    offerableId: uuid("offerable_id").references(() => offerables.id, { onDelete: "cascade" }),
    moduleId: uuid("module_id").references(() => modules.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    status: text("status").notNull().default("active"),
    startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokeReason: text("revoke_reason"),
    gateway: text("gateway"),
    transactionRef: text("transaction_ref"),
  },
  (t) => [
    unique("entitlements_user_offerable_tx_unique").on(t.userId, t.offerableId, t.transactionRef),
    index("entitlements_user_idx").on(t.userId),
    check("entitlements_target_check", sql`(${t.offerableId} is null) <> (${t.moduleId} is null)`),
    check("entitlements_source_check", sql`${t.source} in ('webhook','admin')`),
    check("entitlements_status_check", sql`${t.status} in ('active','revoked')`),
  ],
);

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    offerableId: uuid("offerable_id").notNull().references(() => offerables.id),
    gateway: text("gateway").notNull(),
    externalId: text("external_id").notNull().unique(),
    status: text("status").notNull(),
    amountCents: integer("amount_cents").notNull(),
    currency: char("currency", { length: 3 }).notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    nextChargeAt: timestamp("next_charge_at", { withTimezone: true }),
    pastDueAt: timestamp("past_due_at", { withTimezone: true }),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    accessUntil: timestamp("access_until", { withTimezone: true }),
  },
  (t) => [
    index("subscriptions_user_idx").on(t.userId),
    check("subscriptions_status_check", sql`${t.status} in ('active','past_due','canceled','refunded')`),
  ],
);

export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    gateway: text("gateway").notNull(),
    externalId: text("external_id").notNull(),
    eventType: text("event_type").notNull(),
    payload: jsonb("payload").notNull(),
    status: text("status").notNull().default("received"),
    error: text("error"),
    receivedAt: timestamp("received_at", { withTimezone: true }).defaultNow().notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => [
    unique("webhook_events_gateway_external_unique").on(t.gateway, t.externalId),
    check("webhook_events_status_check", sql`${t.status} in ('received','ok','error','ignored')`),
  ],
);
