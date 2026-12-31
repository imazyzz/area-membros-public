import { index, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

// Rotating this value invalidates issued integration JWTs without logging the owner out.
export const mcpAuthorization = pgTable("mcp_authorization", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  version: uuid("version").defaultRandom().notNull(),
});

// Successful requests are retained so a network retry cannot repeat a catalog mutation.
export const mcpMutation = pgTable("mcp_mutation", {
  id: uuid("id").defaultRandom().primaryKey(),
  actorId: text("actor_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  tool: text("tool").notNull(),
  requestId: uuid("request_id").notNull(),
  inputHash: text("input_hash").notNull(),
  result: jsonb("result").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [unique("mcp_mutation_actor_tool_request_unique").on(t.actorId, t.tool, t.requestId), index("mcp_mutation_created_idx").on(t.createdAt)]);
