"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { SubmitButton } from "@/components/buttons";
import { type Locale, t } from "@/i18n";
import { sendProductNotification } from "@/server/admin/notifications";
import { Panel, ui } from "./ui";

/** Broadcast form; asks for confirmation with the device count, then reports sent/failed/removed. */
export function NotificationForm({ locale, productId, devices, configured }: {
  locale: Locale; productId: string; devices: number; configured: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);

  async function submit(d: FormData) {
    if (!confirm(t(locale, "notify.confirm", { n: devices }))) return;
    setBusy(true);
    const res = await sendProductNotification({
      productId, title: String(d.get("title") ?? ""), body: String(d.get("body") ?? ""), url: String(d.get("url") ?? ""),
    }).catch(() => ({ error: "admin.failed" as const }));
    setBusy(false);
    if ("ok" in res) setMsg({ text: t(locale, "notify.sent", { sent: res.sent, failed: res.failed, removed: res.removed }), error: false });
    else setMsg({ text: t(locale, res.error === "invalid_input" ? "admin.invalidInput" : res.error), error: true });
    router.refresh();
  }

  const blocked = !configured || devices === 0;
  return (
    <div className="grid gap-4">
      <p className={ui.muted}>{t(locale, "notify.intro")}</p>
      {!configured && <p role="alert" className="text-sm text-red-700">{t(locale, "notify.notConfigured")}</p>}
      <Panel title={t(locale, "notify.devices", { n: devices })}>
        <form action={submit} className="grid max-w-xl gap-3">
          <label className={ui.label}>{t(locale, "notify.title")}
            <input name="title" required maxLength={60} className={ui.input} />
          </label>
          <label className={ui.label}>{t(locale, "notify.body")}
            <textarea name="body" rows={3} maxLength={200} className={`${ui.input} py-2`} />
          </label>
          <label className={ui.label}>{t(locale, "notify.url")}
            <input name="url" maxLength={300} placeholder="/" pattern="/.*" className={ui.input} />
            <span className="text-xs font-normal text-foreground/60">{t(locale, "notify.urlHint")}</span>
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <SubmitButton disabled={busy || blocked} className={ui.primary}>{t(locale, "notify.send")}</SubmitButton>
            {devices === 0 && <span className={ui.muted}>{t(locale, "notify.none")}</span>}
          </div>
          {msg && <p role={msg.error ? "alert" : "status"} className={ui.muted}>{msg.text}</p>}
        </form>
      </Panel>
    </div>
  );
}
