"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ActionButton } from "@/components/buttons";
import { type Locale, type MessageKey, t } from "@/i18n";
import { runWebhookTest, type TestStep } from "@/server/admin/webhook-test";
import { Badge, Panel, ui } from "./ui";

type Offer = { externalOfferId: string; offerable: string; kind: string; product: string };

/** One click: signed fake Cakto events at our endpoint, one pass/fail line per step. */
export function WebhookTest({ locale, offers }: { locale: Locale; offers: Offer[] }) {
  const router = useRouter();
  const [offerId, setOfferId] = useState(offers[0]?.externalOfferId ?? "");
  const [result, setResult] = useState<{ steps: TestStep[]; email: string } | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);

  async function start() {
    setError(null);
    setResult(null);
    const r = await runWebhookTest({ externalOfferId: offerId }).catch(() => ({ error: "admin.failed" as const }));
    if ("steps" in r) setResult(r);
    else setError(r.error === "invalid_input" ? "admin.invalidInput" : r.error);
    router.refresh();
  }

  const passed = result?.steps.filter((s) => s.ok).length ?? 0;
  return (
    <Panel title={t(locale, "webhookTest.title")}>
      <div className="grid gap-4">
        <p className={ui.muted}>{t(locale, "webhookTest.intro")}</p>
        {offers.length === 0 ? <p className={ui.muted}>{t(locale, "webhookTest.noOffers")}</p> : (
          <div className="flex flex-wrap items-end gap-3">
            <label className={ui.label}>{t(locale, "webhookTest.offer")}
              <select value={offerId} onChange={(e) => setOfferId(e.target.value)} className={ui.input}>
                {offers.map((o) => (
                  <option key={o.externalOfferId} value={o.externalOfferId}>
                    {`${o.product} · ${o.offerable} (${t(locale, `offers.kind.${o.kind as "main"}`)}) · ${o.externalOfferId}`}
                  </option>
                ))}
              </select>
            </label>
            <ActionButton disabled={!offerId} className={ui.primary} onAction={start}>{t(locale, "webhookTest.run")}</ActionButton>
          </div>
        )}
        {error && <p role="alert" className={ui.muted}>{t(locale, error)}</p>}
        {result && (
          <div role="status" className="grid gap-3">
            <p className="text-sm font-medium">
              <Badge tone={passed === result.steps.length ? "success" : "danger"}>
                {t(locale, "webhookTest.summary", { ok: passed, total: result.steps.length })}
              </Badge>
            </p>
            <ul className="grid gap-2">
              {result.steps.map((s) => (
                <li key={s.step} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
                  <Badge tone={s.ok ? "success" : "danger"}>{t(locale, s.ok ? "webhookTest.ok" : "webhookTest.failed")}</Badge>
                  <span>{t(locale, s.step)}</span>
                  <span className="font-mono text-xs text-foreground/60">{s.detail}</span>
                </li>
              ))}
            </ul>
            <p className={ui.muted}>{t(locale, "webhookTest.buyer", { email: result.email })}</p>
          </div>
        )}
      </div>
    </Panel>
  );
}
