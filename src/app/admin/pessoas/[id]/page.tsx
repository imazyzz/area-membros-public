import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { PersonActions, RevokeButton, UnblockButton } from "@/components/admin/PersonActions";
import { Badge, Empty, PageHeader, Panel, Table, ui } from "@/components/admin/ui";
import { isLocale, LOCALES, type MessageKey, t } from "@/i18n";
import { getPerson, listModules, listOfferables } from "@/server/admin/people-read";
import { getUserSharingFlag } from "@/server/admin/sharing-read";
import { requireAdmin } from "@/server/session";

const UA_MAX = 60;

export default async function PersonPage({ params }: PageProps<"/admin/pessoas/[id]">) {
  const { user } = await requireAdmin();
  const locale = isLocale(user.locale) ? user.locale : LOCALES[0];
  const data = await getPerson((await params).id);
  if (!data) notFound();
  const [offerables, modules, sharing] = await Promise.all([listOfferables(), listModules(), getUserSharingFlag(data.person.id)]);
  const { person } = data;
  const date = (d: Date | null) => (d ? new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(d) : "—");
  const money = (cents: number, currency: string) => new Intl.NumberFormat(locale, { style: "currency", currency }).format(cents / 100);
  const cell = ui.td;
  const muted = `${ui.td} text-foreground/70 tabular-nums`;
  const section = (title: MessageKey, keys: MessageKey[], rows: number, body: ReactNode) => (
    <Panel title={t(locale, title)} flush>
      {rows ? <Table heads={keys.map((k) => t(locale, k))}>{body}</Table> : <Empty>{t(locale, "people.empty")}</Empty>}
    </Panel>
  );

  return (
    <>
      <Link href="/admin/pessoas" className={`w-fit text-sm text-foreground/60 ${ui.link}`}>← {t(locale, "people.title")}</Link>
      <PageHeader title={person.name}>
        {person.blockedAt && <Badge tone="danger">{t(locale, "people.blocked")}</Badge>}
        {sharing && <Badge tone="warning">{t(locale, "sharing.badge")}</Badge>}
      </PageHeader>
      <p className={`-mt-4 ${ui.muted}`}>{person.email} · {person.locale}</p>
      {sharing && <p className={ui.muted}>{sharing.reasons.map((r) => t(locale, `sharing.reason.${r}`)).join(", ")}</p>}
      {person.blockedAt && (
        <Panel className="border-red-600/20 bg-red-50/50">
          <div className="grid gap-3">
            <p className="text-sm">{t(locale, "people.blockedReason", { reason: person.blockedReason ?? "—" })}</p>
            <UnblockButton locale={locale} userId={person.id} />
          </div>
        </Panel>
      )}

      <div className="grid items-start gap-6 xl:grid-cols-[1fr_20rem]">
        <div className="grid min-w-0 gap-6">
          {section("people.purchases", ["people.col.name", "people.col.source", "people.col.status", "people.col.start", "people.col.transaction"], data.entitlements.length, (
            data.entitlements.map((e) => (
              <tr key={e.id}>
                <td className={cell}>{e.name}</td><td className={cell}>{e.source}</td>
                <td className={cell}>
                  <div className="grid gap-2">
                    <span><Badge status={e.status}>{e.status}</Badge>{e.revokeReason && <span className={`ml-2 ${ui.muted}`}>{e.revokeReason}</span>}</span>
                    {e.status === "active" && <RevokeButton locale={locale} entitlementId={e.id} />}
                  </div>
                </td>
                <td className={muted}>{date(e.startedAt)}</td><td className={`${muted} font-mono text-xs`}>{e.transactionRef ?? "—"}</td>
              </tr>
            ))
          ))}

          {section("people.subscriptions", ["people.col.name", "people.col.status", "people.col.amount", "people.col.next", "people.col.until"], data.subscriptions.length, (
            data.subscriptions.map((s) => (
              <tr key={s.id}>
                <td className={cell}>{s.offerable}</td><td className={cell}><Badge status={s.status}>{s.status}</Badge></td>
                <td className={`${cell} tabular-nums`}>{money(s.amountCents, s.currency)}</td>
                <td className={muted}>{date(s.nextChargeAt)}</td><td className={muted}>{date(s.accessUntil)}</td>
              </tr>
            ))
          ))}

          {section("people.accessLog", ["people.col.date", "people.col.place", "people.col.ip", "people.col.device"], data.accessLogs.length, (
            data.accessLogs.map((l) => (
              <tr key={l.id}>
                <td className={muted}>{date(l.createdAt)}</td>
                <td className={cell}>{[l.country, l.city].filter(Boolean).join(" / ") || "—"}</td>
                <td className={`${cell} font-mono text-xs`}>{l.ip}</td>
                <td className={`${cell} text-foreground/70`} title={l.userAgent}>{l.userAgent.length > UA_MAX ? `${l.userAgent.slice(0, UA_MAX)}…` : l.userAgent}</td>
              </tr>
            ))
          ))}

          {section("people.webhooks", ["people.col.date", "people.col.event", "people.col.status"], data.webhookEvents.length, (
            data.webhookEvents.map((w) => (
              <tr key={w.id}>
                <td className={muted}>{date(w.receivedAt)}</td>
                <td className={`${cell} font-mono text-xs`}>{w.gateway} · {w.eventType}</td>
                <td className={cell}><Badge status={w.status}>{w.status}</Badge></td>
              </tr>
            ))
          ))}
        </div>

        <Panel title={t(locale, "people.actions")} className="xl:sticky xl:top-8">
          <PersonActions locale={locale} userId={person.id} current={person.locale} offerables={offerables} modules={modules} />
        </Panel>
      </div>
    </>
  );
}
