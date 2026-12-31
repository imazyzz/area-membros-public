"use client";

import { useState } from "react";
import { Status } from "@/components/admin/catalog-client";
import { ui } from "@/components/admin/ui";
import { type Locale, type MessageKey, t } from "@/i18n";
import { focusRing } from "@/lib/utils";
import { checkIntegrationUpload, prepareIntegrationUpload, uploadIntegrationBrand } from "@/server/admin/mcp-assets";

type Ticket = { ticketId: string; purpose: string; mime: string | null; size: number; status: "pending" | "uploaded" | "completed" };

export function McpAssetUpload({ locale, ticket }: { locale: Locale; ticket: Ticket }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(ticket.status);
  const [msg, setMsg] = useState<MessageKey | null>(null);
  async function upload(file: File) {
    setBusy(true);
    setMsg(null);
    try {
      if (ticket.purpose === "logo" || ticket.purpose === "favicon") {
        const data = new FormData();
        data.set("ticketId", ticket.ticketId);
        data.set("file", file);
        const result = await uploadIntegrationBrand(data);
        if (!("ok" in result)) { setMsg(result.error === "invalid_input" ? "admin.invalidInput" : result.error); return; }
        setStatus("completed");
      } else {
        if (file.size !== ticket.size) { setMsg("upload.badType"); return; }
        const result = await prepareIntegrationUpload({ ticketId: ticket.ticketId });
        if (!("ok" in result) || typeof result.url !== "string") { setMsg("upload.invalid"); return; }
        const response = await fetch(result.url, { method: "PUT", headers: { "Content-Type": result.mime }, body: file });
        if (!response.ok) { setMsg("upload.failed"); return; }
        const checked = await checkIntegrationUpload({ ticketId: ticket.ticketId });
        if (!("ok" in checked) || checked.status !== "uploaded") { setMsg("upload.invalid"); return; }
        setStatus("uploaded");
      }
    } catch { setMsg("upload.failed"); }
    finally { setBusy(false); }
  }
  return (
    <section className={`${ui.card} grid gap-4 p-4`} aria-busy={busy}>
      <p className={ui.muted}>{t(locale, "mcp.uploadHint")}</p>
      {status === "pending" ? (
        <label className={ui.label}>
          {t(locale, "mcp.uploadFile")}
          <input type="file" accept={ticket.mime ?? undefined} disabled={busy} className={focusRing}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) void upload(file);
              event.currentTarget.value = "";
            }} />
        </label>
      ) : <p role="status">{t(locale, status === "completed" ? "mcp.uploadComplete" : "mcp.uploadReady")}</p>}
      <Status locale={locale} msg={msg} />
    </section>
  );
}
