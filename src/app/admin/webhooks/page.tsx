import Link from "next/link";
import { Badge, Empty, PageHeader, Pager, Panel, Table, ui } from "@/components/admin/ui";
import { isLocale, LOCALES, t } from "@/i18n";
import { cn } from "@/lib/utils";
import { WebhookTest } from "@/components/admin/WebhookTest";
import { listWebhookEvents, WEBHOOK_STATUSES } from "@/server/admin/logs-read";
import { listCaktoOffers } from "@/server/admin/offers-read";
import { requireAdmin } from "@/server/session";

const ERR_MAX = 80;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function WebhooksPage({ searchParams }: PageProps<"/admin/webhooks">) {
  const { user } = await requireAdmin();
  const locale = isLocale(user.locale) ? user.locale : LOCALES[0];
  const sp = await searchParams;
  const { rows, page, status, hasNext } = await listWebhookEvents({ status: first(sp.status), page: Number(first(sp.page) ?? 1) });
  const date = (d: Date) => new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(d);
  const href = (st: string | undefined, p: number) => `/admin/webhooks?${new URLSearchParams({ ...(st ? { status: st } : {}), page: String(p) })}`;
  const heads = (["webhook.col.received", "webhook.col.gateway", "webhook.col.event", "webhook.col.status", "webhook.col.error"] as const).map((k) => t(locale, k));
  return (
    <>
      <PageHeader title={t(locale, "webhook.title")} />
      <WebhookTest locale={locale} offers={await listCaktoOffers()} />
      <nav aria-label={t(locale, "webhook.filterLabel")} className="flex w-fit flex-wrap gap-1 rounded-lg bg-foreground/5 p-1">
        {[undefined, ...WEBHOOK_STATUSES].map((st) => (
          <Link
            key={st ?? "all"} href={href(st, 1)} aria-current={st === status ? "page" : undefined}
            className={cn(ui.button, "min-h-9 border-transparent bg-transparent", st === status && "bg-surface shadow-xs")}
          >
            {t(locale, `webhook.filter.${st ?? "all"}`)}
          </Link>
        ))}
      </nav>
      <Panel flush>
        {rows.length ? (
          <Table heads={[...heads, ""]}>
            {rows.map((w) => (
              <tr key={w.id} className={w.stuck ? "bg-amber-50/60" : "hover:bg-foreground/[0.02]"}>
                <td className={`${ui.td} whitespace-nowrap text-foreground/70 tabular-nums`}>{date(w.receivedAt)}</td>
                <td className={ui.td}>{w.gateway}</td>
                <td className={`${ui.td} font-mono text-xs`}>{w.eventType}</td>
                <td className={ui.td}>
                  <span className="flex flex-wrap gap-1">
                    <Badge status={w.status}>{w.status}</Badge>
                    {w.stuck && <Badge tone="warning">{t(locale, "webhook.stuck")}</Badge>}
                  </span>
                </td>
                <td className={`${ui.td} text-foreground/70`} title={w.error ?? undefined}>
                  {w.error && w.error.length > ERR_MAX ? `${w.error.slice(0, ERR_MAX)}…` : (w.error ?? "—")}
                </td>
                <td className={`${ui.td} text-right`}><Link href={`/admin/webhooks/${w.id}`} className={ui.link}>{t(locale, "webhook.detail")}</Link></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>{t(locale, "people.empty")}</Empty>}
      </Panel>
      <Pager
        label={t(locale, "list.pages")} prevText={t(locale, "list.prev")} nextText={t(locale, "list.next")}
        prev={page > 1 ? href(status, page - 1) : undefined} next={hasNext ? href(status, page + 1) : undefined}
      />
    </>
  );
}
