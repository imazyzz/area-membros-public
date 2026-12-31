"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ActionButton } from "@/components/buttons";
import { type Locale, type MessageKey, t } from "@/i18n";
import { reprocessWebhookEvent } from "@/server/admin/logs";
import { ui } from "./ui";

export function ReprocessButton({ locale, id }: { locale: Locale; id: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const run = async () => {
    const res = (await reprocessWebhookEvent({ id }).catch(() => ({ error: "admin.failed" }))) as { status?: string; error?: string };
    if (res.status === "ok") setMsg(t(locale, "admin.done"));
    else if (res.status === "error") setMsg(t(locale, "webhook.reprocessFailed", { error: res.error ?? "" }));
    else setMsg(t(locale, res.error === "invalid_input" ? "admin.invalidInput" : ((res.error as MessageKey | undefined) ?? "admin.failed")));
    router.refresh();
  };
  return (
    <div className="grid gap-1">
      <ActionButton className={ui.button} onAction={run}>
        {t(locale, "webhook.reprocess")}
      </ActionButton>
      {msg && <p role="status" className={ui.muted}>{msg}</p>}
    </div>
  );
}
