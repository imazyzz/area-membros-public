import "server-only";
import type { z } from "zod";

/** The transport authenticates the actor before executing an operation. */
export type OperationContext = { admin: { user: { id: string } }; currentHost?: string; allowFileRemoval?: boolean };

export function defineOperation<I, O>(schema: z.ZodType<I>, execute: (input: I, ctx: OperationContext) => Promise<O>) {
  return { schema, execute };
}
