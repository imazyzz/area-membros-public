import Link from "next/link";
import { Badge, Empty, PageHeader, Pager, Panel, Stat, Table, ui } from "@/components/admin/ui";
import { isLocale, LOCALES, type MessageKey, t } from "@/i18n";
import { cn } from "@/lib/utils";
import { getSubscriptionDashboard, listSubscriptions } from "@/server/admin/metrics-read";
import { requireAdmin } from "@/server/session";

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const STATUSES = ["active", "past_due", "canceled", "refunded"] as const;

export default async function SubscriptionsPage({ searchParams }: PageProps<"/admin/assinaturas">) {
  const { user } = await requireAdmin();
  const locale = isLocale(user.locale) ? user.locale : LOCALES[0];
  const sp = await searchParams;
  const status = STATUSES.find((s) => s === first(sp.status));
  const page = Math.max(1, Number.parseInt(first(sp.page) ?? "1", 10) || 1);
  const [m, list] = await Promise.all([getSubscriptionDashboard(), listSubscriptions({ page, status })]);
  const money = (cents: number, currency: string) => new Intl.NumberFormat("pt-BR", { style: "currency", currency }).format(cents / 100);
  const date = (d: Date | null) => (d ? new Intl.DateTimeFormat(locale, { dateStyle: "short", timeZone: "UTC" }).format(d) : "—");
  const href = (p: number) => `/admin/assinaturas?${new URLSearchParams({ ...(status ? { status } : {}), page: String(p) })}`;
  const statusText = (s: string) => ((STATUSES as readonly string[]).includes(s) ? t(locale, `sub.status.${s as (typeof STATUSES)[number]}`) : s);
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  const mrr = Object.entries(m.mrr);
  const heads: MessageKey[] = ["subs.col.email", "people.col.name", "people.col.status", "people.col.amount", "subs.col.started", "people.col.next"];
  return (
    <>
      <PageHeader title={t(locale, "subs.title")} />
      <section aria-label={t(locale, "subs.metrics")} className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat label={t(locale, "subs.mrr")}>
          {mrr.length ? mrr.map(([c, v]) => <span key={c} className="block">{money(v, c)}</span>) : "—"}
        </Stat>
        <Stat label={t(locale, "subs.active")}>{m.active}</Stat>
        <Stat label={t(locale, "subs.canceledMonth")}>{m.canceledThisMonth}</Stat>
        <Stat label={t(locale, "subs.churn")}>
          {new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 }).format(m.churnMonth)}
        </Stat>
      </section>
      <nav aria-label={t(locale, "subs.filter")} className="flex w-fit flex-wrap gap-1 rounded-lg bg-foreground/5 p-1">
        {[undefined, ...STATUSES].map((s) => (
          <Link
            key={s ?? "all"} href={s ? `/admin/assinaturas?status=${s}` : "/admin/assinaturas"} aria-current={s === status ? "page" : undefined}
            className={cn(ui.button, "min-h-9 border-transparent bg-transparent", s === status && "bg-surface shadow-xs")}
          >
            {s ? statusText(s) : t(locale, "subs.all")}
          </Link>
        ))}
      </nav>
      <Panel flush>
        {list.items.length ? (
          <Table heads={heads.map((k) => t(locale, k))}>
            {list.items.map((r) => (
              <tr key={r.id} className="hover:bg-foreground/[0.02]">
                <td className={ui.td}><Link href={`/admin/pessoas/${r.userId}`} className={ui.link}>{r.email}</Link></td>
                <td className={ui.td}>{r.offerable}</td>
                <td className={ui.td}><Badge status={r.status}>{statusText(r.status)}</Badge></td>
                <td className={`${ui.td} tabular-nums`}>{money(r.amountCents, r.currency)}</td>
                <td className={`${ui.td} text-foreground/70 tabular-nums`}>{date(r.startedAt)}</td>
                <td className={`${ui.td} text-foreground/70 tabular-nums`}>{date(r.nextChargeAt)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>{t(locale, "people.empty")}</Empty>}
      </Panel>
      <Pager
        label={t(locale, "subs.pagination")} prevText={t(locale, "subs.prev")} nextText={t(locale, "subs.next")}
        prev={page > 1 ? href(page - 1) : undefined} next={page < pages ? href(page + 1) : undefined}
      >
        {t(locale, "subs.page", { page, pages })}
      </Pager>
    </>
  );
}
