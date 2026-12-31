import Link from "next/link";
import { CancelSubscriptionDialog } from "@/components/CancelSubscriptionDialog";
import { SignOutButton } from "@/components/SignOutButton";
import { t } from "@/i18n";
import { focusRing } from "@/lib/utils";
import { getAccount } from "@/server/account";
import { requireMember } from "@/server/session";
import { BackLink } from "../back-link";

export default async function AccountPage() {
  const { user, product, locale } = await requireMember();
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "long" });
  const { subs, upcomingTitles } = await getAccount(user.id, product.id, locale);

  return (
    <div className="grid gap-4">
      <BackLink locale={locale} />
      <h1 className="font-heading text-3xl">{t(locale, "account.title")}</h1>
      {subs.length === 0 && <p>{t(locale, "account.empty")}</p>}
      {subs.map((sub) => (
        <section key={sub.id} className="grid gap-2 rounded-[20px] border border-foreground/10 bg-surface p-4">
          <h2 className="font-heading text-xl">{t(locale, `sub.status.${sub.status as "active"}`)}</h2>
          {sub.status !== "refunded" && (
            <p>{t(locale, "sub.amount", { amount: new Intl.NumberFormat(locale, { style: "currency", currency: sub.currency }).format(sub.amountCents / 100) })}</p>
          )}
          {sub.status === "canceled" && sub.accessUntil && <p>{t(locale, "cancel.accessUntil", { date: date.format(sub.accessUntil) })}</p>}
          {(sub.status === "active" || sub.status === "past_due") && sub.nextChargeAt && (
            <p>{t(locale, "sub.nextCharge", { date: date.format(sub.nextChargeAt) })}</p>
          )}
          {sub.gateway === "cakto" && (sub.status === "active" || sub.status === "past_due") && (
            <CancelSubscriptionDialog locale={locale} subscriptionId={sub.id} upcomingTitles={upcomingTitles} />
          )}
        </section>
      ))}
      <Link href="/conta/seguranca" className={`inline-flex min-h-11 items-center underline ${focusRing}`}>
        {t(locale, "account.security")}
      </Link>
      <SignOutButton locale={locale} />
    </div>
  );
}
