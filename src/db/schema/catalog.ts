import { sql } from "drizzle-orm";
import type { ThemeTokens } from "@/theme/tokens";
import {
  type AnyPgColumn, boolean, check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, unique, uuid,
} from "drizzle-orm/pg-core";

// shortcut: localized text is jsonb { "pt-BR": "...", es?: "...", en?: "..." }; type it via $type once Task 3 defines the locale map.
export type Localized = Record<string, string>;

/** Admin pop-up shown when a member opens the app; `version` changes on every save so it shows again. */
export type ProductPopup = {
  active: boolean;
  title: Localized;
  body: Localized;
  ctaLabel: Localized;
  href: string | null;
  imageKey: string | null;
  version: number;
};

export const products = pgTable("products", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  revision: integer("revision").default(1).notNull(),
  hosts: text("hosts").array().notNull().default(sql`'{}'::text[]`),
  theme: jsonb("theme").$type<ThemeTokens>().notNull(),
  emailFrom: text("email_from"),
  // Where member replies go (e.g. a support inbox); the sender address often has no mailbox.
  replyTo: text("reply_to"),
  popup: jsonb("popup").$type<ProductPopup>(),
});

export const offerables = pgTable(
  "offerables",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    kind: text("kind").notNull(),
    dependsOnOfferableId: uuid("depends_on_offerable_id").references((): AnyPgColumn => offerables.id),
    grantsMonthly: boolean("grants_monthly").default(false).notNull(),
  },
  (t) => [
    unique("offerables_product_slug_unique").on(t.productId, t.slug),
    check("offerables_kind_check", sql`${t.kind} in ('main','orderbump','upsell','downsell','subscription')`),
  ],
);

export const sections = pgTable(
  "sections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    title: jsonb("title").$type<Localized>().notNull(),
  },
  (t) => [index("sections_product_position_idx").on(t.productId, t.position)],
);

export const banners = pgTable(
  "banners",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    imageKey: text("image_key").notNull(),
    mobileImageKey: text("mobile_image_key"),
    href: text("href"),
    alt: jsonb("alt").$type<Localized>().notNull(),
    active: boolean("active").default(true).notNull(),
  },
  (t) => [index("banners_product_position_idx").on(t.productId, t.position)],
);

export const modules = pgTable(
  "modules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    position: integer("position").notNull(),
    title: jsonb("title").$type<Localized>().notNull(),
    description: jsonb("description").$type<Localized>().notNull(),
    coverKey: text("cover_key"),
    kind: text("kind").notNull(),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    dripDays: integer("drip_days"),
    sectionId: uuid("section_id").references(() => sections.id, { onDelete: "set null" }),
  },
  (t) => [
    unique("modules_product_slug_unique").on(t.productId, t.slug),
    index("modules_section_idx").on(t.sectionId),
    check("modules_kind_check", sql`${t.kind} in ('standard','monthly','trail','bonus')`),
  ],
);

export const offerableModules = pgTable(
  "offerable_modules",
  {
    offerableId: uuid("offerable_id").notNull().references(() => offerables.id, { onDelete: "cascade" }),
    moduleId: uuid("module_id").notNull().references(() => modules.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.offerableId, t.moduleId] }), index("offerable_modules_module_idx").on(t.moduleId)],
);

export const contentItems = pgTable(
  "content_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    moduleId: uuid("module_id").notNull().references(() => modules.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    type: text("type").notNull(),
    title: jsonb("title").$type<Localized>().notNull(),
    body: jsonb("body"), // Trilha task text
  },
  (t) => [
    unique("content_items_module_position_unique").on(t.moduleId, t.position),
    check("content_items_type_check", sql`${t.type} in ('pdf','audio','video','link','xlsx')`),
  ],
);

export const contentFiles = pgTable(
  "content_files",
  {
    itemId: uuid("item_id").notNull().references(() => contentItems.id, { onDelete: "cascade" }),
    locale: text("locale").notNull(),
    // Exactly one source: a private R2 object, a video embed, or an external link.
    r2Key: text("r2_key"),
    videoUrl: text("video_url"),
    externalUrl: text("external_url"),
  },
  (t) => [
    primaryKey({ columns: [t.itemId, t.locale] }),
    check("content_files_source_check", sql`num_nonnulls(${t.r2Key}, ${t.videoUrl}, ${t.externalUrl}) = 1`),
  ],
);
