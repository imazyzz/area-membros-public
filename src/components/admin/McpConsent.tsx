"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { LOCALES, t } from "@/i18n";
import { ui } from "./ui";

export function McpConsent({ query }: { query: string }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const locale = LOCALES[0];

  async function consent(accept: boolean) {
    setBusy(true);
    setFailed(false);
    try {
      const response = await authClient.oauth2.consent({ accept, oauth_query: query });
      if (response.error) { setBusy(false); setFailed(true); }
    } catch { setBusy(false); setFailed(true); }
  }

  return <div className="grid gap-3">
    <div className="flex gap-3">
      <button type="button" className={ui.primary} disabled={busy} aria-busy={busy} onClick={() => void consent(true)}>{t(locale, "mcp.authorize")}</button>
      <button type="button" className={ui.button} disabled={busy} onClick={() => void consent(false)}>{t(locale, "mcp.deny")}</button>
    </div>
    {failed && <p role="alert">{t(locale, "admin.failed")}</p>}
  </div>;
}
