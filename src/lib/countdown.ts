import { type Locale, t } from "@/i18n";

const DAY_MS = 86_400_000;

/** Whole days until a drip module opens (partial days round up, minimum 1) and its label. */
export function dripCountdown(locale: Locale, opensAt: Date, now: Date = new Date()) {
  const days = Math.max(1, Math.ceil((opensAt.getTime() - now.getTime()) / DAY_MS));
  return { days, text: days === 1 ? t(locale, "bonus.countdownOne") : t(locale, "bonus.countdown", { dias: days }) };
}
