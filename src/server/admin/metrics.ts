export type SubRow = {
  status: string;
  amountCents: number;
  currency: string;
  startedAt: Date;
  canceledAt: Date | null;
};

/**
 * Pure. Months are UTC calendar months.
 * shortcut: MRR sums amountCents without normalizing recurrence_period (assumes monthly billing), normalize when a non-monthly plan ships.
 */
export function subscriptionMetrics(subs: SubRow[], now: Date) {
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const monthEnd = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  const mrr: Record<string, number> = {};
  let active = 0;
  let canceledThisMonth = 0;
  let activeAtMonthStart = 0;
  let churned = 0;
  for (const s of subs) {
    if (s.status === "active") {
      active++;
      mrr[s.currency] = (mrr[s.currency] ?? 0) + s.amountCents;
    }
    const canceledAt = s.canceledAt?.getTime();
    const canceledInMonth = canceledAt !== undefined && canceledAt >= monthStart && canceledAt < monthEnd;
    if (canceledInMonth) canceledThisMonth++;
    // Churn counts only the cohort of the denominator: active at month start, never refunded.
    if (s.status !== "refunded" && s.startedAt.getTime() < monthStart && (canceledAt === undefined || canceledAt >= monthStart)) {
      activeAtMonthStart++;
      if (canceledInMonth) churned++;
    }
  }
  return { mrr, active, canceledThisMonth, churnMonth: activeAtMonthStart ? churned / activeAtMonthStart : 0 };
}
