import { index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { products } from "./catalog";

export const mcpAssetUpload = pgTable("mcp_asset_upload", {
  id: uuid("id").defaultRandom().primaryKey(),
  actorId: text("actor_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  purpose: text("purpose").notNull(),
  key: text("key"),
  mime: text("mime"),
  size: integer("size").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
}, (t) => [index("mcp_asset_upload_actor_idx").on(t.actorId), index("mcp_asset_upload_product_idx").on(t.productId), index("mcp_asset_upload_expires_idx").on(t.expiresAt)]);
