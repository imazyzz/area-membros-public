import type { InternalEvent } from "@/server/commerce";

export type TranslatedEvent = {
  externalId: string;
  eventType: string;
  /** null = ignored (unmapped event) or failed validation (then `error` is set). */
  event: InternalEvent | null;
  error?: string;
};

export interface GatewayAdapter {
  name: string;
  /** Never throws; false on any missing or invalid signature input. `now` is injectable for tests. */
  verify(req: { rawBody: string; headers: Headers }, now?: number): boolean;
  /** `receivedAt` (default now) dates events whose payload carries no time of their own. */
  translate(rawBody: string, receivedAt?: Date): TranslatedEvent[];
}
