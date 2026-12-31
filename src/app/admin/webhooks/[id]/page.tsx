import Link from "next/link";
import { notFound } from "next/navigation";
import { ReprocessButton } from "@/components/admin/ReprocessButton";
import { Badge, PageHeader, Panel, ui } from "@/components/admin/ui";
import { isLocale, LOCALES, t } from "@/i18n";
import { getWebhookEvent } from "@/server/admin/logs-read";
import { requireAdmin } from "@/server/session";

export default async function WebhookPage({ params }: PageProps<"/admin/webhooks/[id]">) {
  const { user } = await requireAdmin();
  const locale = isLocale(user.locale) ? user.locale : LOCALES[0];
  const ev = await getWebhookEvent((await params).id);
  if (!ev) notFound();
  const date = (d: Date | null) => (d ? new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "medium" }).format(d) : "—");
  const fields: [string, string][] = [
    [t(locale, "webhook.col.gateway"), ev.gateway],
    [t(locale, "webhook.externalId"), ev.externalId],
    [t(locale, "webhook.col.received"), date(ev.receivedAt)],
    [t(locale, "webhook.processedAt"), date(ev.processedAt)],
    [t(locale, "webhook.col.error"), ev.error ?? "—"],
  ];
  return (
    <>
      <Link href="/admin/webhooks" className={`w-fit text-sm text-foreground/60 ${ui.link}`}>← {t(locale, "webhook.back")}</Link>
      <PageHeader title={<span className="font-mono text-xl">{ev.eventType}</span>}>
        <Badge status={ev.status}>{ev.status}</Badge>
      </PageHeader>
      <Panel>
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[12rem_1fr]">
          {fields.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-foreground/60">{k}</dt><dd className="break-all">{v}</dd>
            </div>
          ))}
        </dl>
        {ev.error !== "invalid_signature" && <div className="mt-4 border-t border-foreground/10 pt-4"><ReprocessButton locale={locale} id={ev.id} /></div>}
      </Panel>
      <Panel title={t(locale, "webhook.payload")} flush>
        <pre className="overflow-x-auto border-t border-foreground/10 bg-foreground/[0.02] p-4 font-mono text-xs leading-relaxed">{JSON.stringify(ev.payload, null, 2)}</pre>
      </Panel>
    </>
  );
}
