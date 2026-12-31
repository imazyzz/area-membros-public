import Link from "next/link";
import { Badge, Empty, PageHeader, Panel, Table, ui } from "@/components/admin/ui";
import { isLocale, LOCALES, t } from "@/i18n";
import { listSharingFlags } from "@/server/admin/sharing-read";
import { requireAdmin } from "@/server/session";

export default async function SharingPage() {
  const { user } = await requireAdmin();
  const locale = isLocale(user.locale) ? user.locale : LOCALES[0];
  const flags = await listSharingFlags();
  return (
    <>
      <PageHeader title={t(locale, "sharing.title")} />
      <Panel flush>
        {flags.length ? (
          <Table heads={[t(locale, "people.name"), t(locale, "people.email"), t(locale, "sharing.col.usage"), t(locale, "sharing.col.reasons")]}>
            {flags.map((f) => (
              <tr key={f.userId} className="hover:bg-foreground/[0.02]">
                <td className={ui.td}><Link href={`/admin/pessoas/${f.userId}`} className={ui.link}>{f.name}</Link></td>
                <td className={`${ui.td} text-foreground/70`}>{f.email}</td>
                <td className={`${ui.td} text-foreground/70`}>{t(locale, "sharing.counts", { devices: f.devices, ips: f.ips, countries: f.countries })}</td>
                <td className={ui.td}>
                  <span className="flex flex-wrap gap-1">
                    {f.reasons.map((r) => <Badge key={r} tone="warning">{t(locale, `sharing.reason.${r}`)}</Badge>)}
                  </span>
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>{t(locale, "sharing.none")}</Empty>}
      </Panel>
    </>
  );
}
