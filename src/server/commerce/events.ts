import "server-only";
import { getDb } from "@/db";
import { handlePurchase } from "./purchase";
import { handleChargeback, handleRefund } from "./refund";
import { handleSubscriptionEvent } from "./subscription";

export type InternalEvent =
  | {
      type: "purchase_approved"; gateway: string; transactionRef: string; externalOfferId: string;
      customer: { email: string; name: string }; amountCents: number; currency: string; paidAt: Date;
      subscription?: { externalId: string; nextChargeAt: Date | null };
    }
  | { type: "refunded" | "chargeback"; gateway: string; transactionRef: string; externalOfferId: string; customerEmail: string }
  | {
      type: "subscription_renewed" | "subscription_past_due" | "subscription_canceled";
      gateway: string; subscriptionExternalId: string; at: Date; nextChargeAt: Date | null;
    };
export type ProcessResult = { status: "ok" } | { status: "error"; error: string };

type Db = ReturnType<typeof getDb>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
/** Side effect run after commit; must not throw. */
export type Task = () => Promise<void>;

export async function processInternalEvent(
  e: InternalEvent,
  deps: { after?: (fn: Task) => void } = {},
): Promise<ProcessResult> {
  const tasks: Task[] = [];
  const result = await getDb().transaction(async (tx): Promise<ProcessResult> => {
    switch (e.type) {
      case "purchase_approved":
        return handlePurchase(tx, e, tasks);
      case "refunded":
        return handleRefund(tx, e, tasks);
      case "chargeback":
        return handleChargeback(tx, e, tasks);
      default:
        return handleSubscriptionEvent(tx, e);
    }
  });
  // Scheduled only after commit; without `after` (scripts, reprocess) they run before returning.
  if (deps.after) tasks.forEach(deps.after);
  else await Promise.all(tasks.map((fn) => fn()));
  return result;
}
