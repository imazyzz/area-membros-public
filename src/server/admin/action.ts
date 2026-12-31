import "server-only";
import type { z } from "zod";
import { type Member, requireAdmin } from "@/server/session";

export type InvalidInput = { error: "invalid_input" };

/**
 * Every server action under src/server/admin is built with this.
 * Order: requireAdmin() first (non-admin → notFound(), admin without 2FA → redirect), then zod parse.
 * Contract: invalid input returns `{ error: "invalid_input" }` (never throws) and `fn` does not run.
 */
export function adminAction<I, O>(
  schema: z.ZodType<I>,
  fn: (input: I, ctx: { admin: Member }) => Promise<O>,
): (raw: unknown) => Promise<O | InvalidInput> {
  return async (raw) => {
    const admin = await requireAdmin();
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return { error: "invalid_input" };
    return fn(parsed.data, { admin });
  };
}
