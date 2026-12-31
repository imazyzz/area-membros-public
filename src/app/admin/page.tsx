import Link from "next/link";
import { PageHeader, Panel, Stat, Table, ui } from "@/components/admin/ui";
import { isLocale, LOCALES, t } from "@/i18n";
import { focusRing } from "@/lib/utils";
import { countRecentWebhookErrors, countStuckWebhooks, listBuyersWithoutPassword } from "@/server/admin/logs-read";
import { requireAdmin } from "@/server/session";

export default async function AdminHome() {
  const { user } = await requireAdmin();
  const locale = isLocale(user.locale) ? user.locale : LOCALES[0];
  const now = new Date();
  const [errors, stuck, noPassword] = await Promise.all([
    countRecentWebhookErrors(now), countStuckWebhooks(now), listBuyersWithoutPassword(now),
  ]);
  return (
    <>
      <PageHeader title={t(locale, "admin.title")} />
      <section aria-label={t(locale, "admin.title")} className="grid gap-4 sm:grid-cols-3">
        <Link href="/admin/webhooks?status=error&page=1" className={`rounded-xl hover:opacity-80 ${focusRing}`}>
          <Stat label={t(locale, "admin.webhookErrors")}>{errors}</Stat>
        </Link>
        <Link href="/admin/webhooks?status=received&page=1" className={`rounded-xl hover:opacity-80 ${focusRing}`}>
          <Stat label={t(locale, "admin.stuckWebhooks")}>{stuck}</Stat>
        </Link>
        <Stat label={t(locale, "admin.noPassword")}>{noPassword.length}</Stat>
      </section>
      {noPassword.length > 0 && (
        <Panel title={t(locale, "admin.noPassword")} flush>
          <Table heads={[t(locale, "people.name"), t(locale, "people.email")]}>
            {noPassword.map((p) => (
              <tr key={p.id} className="hover:bg-foreground/[0.02]">
                <td className={ui.td}><Link href={`/admin/pessoas/${p.id}`} className={ui.link}>{p.name}</Link></td>
                <td className={`${ui.td} text-foreground/70`}>{p.email}</td>
              </tr>
            ))}
          </Table>
        </Panel>
      )}
    </>
  );
}
