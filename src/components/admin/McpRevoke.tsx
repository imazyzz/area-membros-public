"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LOCALES, t } from "@/i18n";
import { revokeIntegrations } from "@/server/admin/mcp";
import { ui } from "./ui";

export function McpRevoke() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const router = useRouter();
  async function revoke() {
    setBusy(true);
    setFailed(false);
    try {
      const response = await revokeIntegrations({});
      if ("error" in response) setFailed(true);
      else router.refresh();
    } catch { setFailed(true); }
    setBusy(false);
  }
  return <div className="grid gap-3">
    <p className={ui.muted}>{t(LOCALES[0], "mcp.revokeHint")}</p>
    <button type="button" className={ui.button} disabled={busy} aria-busy={busy} onClick={() => void revoke()}>{t(LOCALES[0], "mcp.revoke")}</button>
    {failed && <p role="alert">{t(LOCALES[0], "admin.failed")}</p>}
  </div>;
}
