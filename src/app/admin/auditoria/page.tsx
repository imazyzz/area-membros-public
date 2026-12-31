import Link from "next/link";
import { Empty, PageHeader, Pager, Panel, Table, ui } from "@/components/admin/ui";
import { isLocale, LOCALES, t } from "@/i18n";
import { listAudit } from "@/server/admin/logs-read";
import { requireAdmin } from "@/server/session";

export default async function AuditPage({ searchParams }: PageProps<"/admin/auditoria">) {
  const { user } = await requireAdmin();
  const locale = isLocale(user.locale) ? user.locale : LOCALES[0];
  const raw = (await searchParams).page;
  const { rows, page, hasNext } = await listAudit({ page: Number(Array.isArray(raw) ? raw[0] : (raw ?? 1)) });
  const date = (d: Date) => new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(d);
  const heads = (["audit.col.date", "audit.col.actor", "audit.col.action", "audit.col.target", "audit.col.details"] as const).map((k) => t(locale, k));
  return (
    <>
      <PageHeader title={t(locale, "audit.title")} />
      <Panel flush>
        {rows.length ? (
          <Table heads={heads}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={`${ui.td} whitespace-nowrap text-foreground/70 tabular-nums`}>{date(r.createdAt)}</td>
                <td className={ui.td}>{r.actorEmail ?? "—"}</td>
                <td className={`${ui.td} font-mono text-xs`}>{r.action}</td>
                <td className={ui.td}>
                  {r.targetUserId ? <Link href={`/admin/pessoas/${r.targetUserId}`} className={ui.link}>{r.targetEmail ?? r.targetUserId}</Link> : "—"}
                </td>
                <td className={`${ui.td} max-w-md font-mono text-xs break-all text-foreground/70`}>{JSON.stringify(r.details)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>{t(locale, "people.empty")}</Empty>}
      </Panel>
      <Pager
        label={t(locale, "list.pages")} prevText={t(locale, "list.prev")} nextText={t(locale, "list.next")}
        prev={page > 1 ? `/admin/auditoria?page=${page - 1}` : undefined} next={hasNext ? `/admin/auditoria?page=${page + 1}` : undefined}
      />
    </>
  );
}
