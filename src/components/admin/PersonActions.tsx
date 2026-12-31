"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ActionButton, SubmitButton } from "@/components/buttons";
import { LOCALES, type Locale, type MessageKey, t } from "@/i18n";
import { grantAccess, resendAccessEmail, revokeAccess, setLocale, unblockUser } from "@/server/admin/people";
import { ui } from "./ui";

const field = ui.input;
const button = ui.button;
type Opt = { id: string; name: string };

/** Runs an action, shows its result in a status line, refreshes the server data. */
function useRun(locale: Locale) {
  const router = useRouter();
  const [msg, setMsg] = useState<MessageKey | null>(null);
  const run = async (action: Promise<unknown>) => {
    const res = (await action.catch(() => ({ error: "admin.failed" }))) as { error?: string };
    setMsg(res.error === "invalid_input" ? "admin.invalidInput" : ((res.error as MessageKey | undefined) ?? "admin.done"));
    router.refresh();
  };
  return { run, status: msg && <p role="status" className={ui.muted}>{t(locale, msg)}</p> };
}

export function RevokeButton({ locale, entitlementId }: { locale: Locale; entitlementId: string }) {
  const { run, status } = useRun(locale);
  return (
    <form action={(d) => run(revokeAccess({ entitlementId, reason: d.get("reason") }))} className="flex flex-wrap items-center gap-2">
      <input name="reason" required minLength={3} maxLength={200} aria-label={t(locale, "people.revokeReason")} placeholder={t(locale, "people.revokeReason")} className={field} />
      <SubmitButton className={button}>{t(locale, "people.revoke")}</SubmitButton>
      {status}
    </form>
  );
}

export function UnblockButton({ locale, userId }: { locale: Locale; userId: string }) {
  const { run, status } = useRun(locale);
  return (
    <div className="grid gap-1">
      <ActionButton className={button} onAction={() => run(unblockUser({ userId }))}>{t(locale, "people.unblock")}</ActionButton>
      <p className={ui.muted}>{t(locale, "people.unblockHint")}</p>
      {status}
    </div>
  );
}

export function PersonActions(p: { locale: Locale; userId: string; current: string; offerables: Opt[]; modules: Opt[] }) {
  const { locale, userId } = p;
  const { run, status } = useRun(locale);
  return (
    <div className="grid gap-5">
      <form action={(d) => run(grantAccess({ userId, offerableIds: d.getAll("offerableIds"), moduleIds: d.getAll("moduleIds") }))} className="grid gap-3">
        <fieldset className="grid gap-1">
          <legend className="text-sm font-medium">{t(locale, "people.offerables")}</legend>
          {p.offerables.map((o) => <label key={o.id} className={ui.check}><input type="checkbox" name="offerableIds" value={o.id} />{o.name}</label>)}
        </fieldset>
        <fieldset className="grid gap-1">
          <legend className="text-sm font-medium">{t(locale, "people.grantModules")}</legend>
          <p className={ui.muted}>{t(locale, "people.grantMonthlyHint")}</p>
          {p.modules.map((o) => <label key={o.id} className={ui.check}><input type="checkbox" name="moduleIds" value={o.id} />{o.name}</label>)}
        </fieldset>
        <SubmitButton className={ui.primary}>{t(locale, "people.grant")}</SubmitButton>
      </form>
      <form action={(d) => run(setLocale({ userId, locale: d.get("locale") }))} className="flex flex-wrap items-end gap-2 border-t border-foreground/10 pt-5">
        <label className={ui.label}>{t(locale, "people.locale")}
          <select name="locale" defaultValue={p.current} className={field}>{LOCALES.map((l) => <option key={l}>{l}</option>)}</select>
        </label>
        <SubmitButton className={button}>{t(locale, "people.saveLocale")}</SubmitButton>
      </form>
      <ActionButton className={button} onAction={() => run(resendAccessEmail({ userId }))}>{t(locale, "people.resend")}</ActionButton>
      {status}
    </div>
  );
}
