"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { type Locale, type MessageKey, t } from "@/i18n";
import { authClient } from "@/lib/auth-client";
import { focusRing } from "@/lib/utils";

type Setup = { totpURI: string; backupCodes: string[] };

const input = `rounded border border-foreground/30 bg-surface px-3 py-2 text-base ${focusRing}`;
const button = `min-h-11 rounded-xl bg-accent px-4 font-medium text-background disabled:opacity-60 ${focusRing}`;

const value = (event: FormEvent<HTMLFormElement>, name: string) =>
  String(new FormData(event.currentTarget).get(name) ?? "");

// shortcut: shows the otpauth URI and secret as text (no QR library installed), add a QR image if members struggle.
export function TwoFactorSettings({ locale, enabled, isAdmin }: { locale: Locale; enabled: boolean; isAdmin: boolean }) {
  const router = useRouter();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  async function run(event: FormEvent<HTMLFormElement>, call: () => Promise<{ error: unknown }>, onOk: () => void) {
    event.preventDefault();
    setBusy(true);
    setError(false);
    const result = await call();
    setBusy(false);
    if (result.error) return setError(true);
    onOk();
  }

  const passwordForm = (label: MessageKey, onSubmit: (event: FormEvent<HTMLFormElement>) => void) => (
    <form onSubmit={onSubmit} className="flex max-w-sm flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm">
        {t(locale, "auth.password")}
        <input name="password" type="password" autoComplete="current-password" required className={input} />
      </label>
      {error && <p role="alert" className="text-sm">{t(locale, "auth.error")}</p>}
      <button type="submit" disabled={busy} aria-busy={busy || undefined} className={button}>{t(locale, label)}</button>
    </form>
  );

  if (notice) return <p role="status">{t(locale, notice)}</p>;

  if (setup) {
    const secret = new URL(setup.totpURI).searchParams.get("secret") ?? "";
    return (
      <div className="grid gap-4">
        <p>{t(locale, "security.uri")}</p>
        <a href={setup.totpURI} className={`break-all rounded bg-surface p-2 font-mono text-sm underline ${focusRing}`}>{setup.totpURI}</a>
        <p>{t(locale, "security.secret")}</p>
        <code className="break-all rounded bg-surface p-2 text-lg tracking-wider">{secret}</code>
        <p>{t(locale, "security.backup")}</p>
        <ul className="grid grid-cols-2 gap-1 font-mono text-sm">
          {setup.backupCodes.map((code) => <li key={code}>{code}</li>)}
        </ul>
        <form
          onSubmit={(event) =>
            void run(event, () => authClient.twoFactor.verifyTotp({ code: value(event, "code") }), () => {
              setSetup(null);
              setNotice("security.done");
              router.refresh();
            })
          }
          className="flex max-w-sm flex-col gap-4"
        >
          <label className="flex flex-col gap-1 text-sm">
            {t(locale, "auth.totp")}
            <input name="code" type="text" inputMode="numeric" autoComplete="one-time-code" required className={input} />
          </label>
          {error && <p role="alert" className="text-sm">{t(locale, "auth.error")}</p>}
          <button type="submit" disabled={busy} aria-busy={busy || undefined} className={button}>{t(locale, "auth.totp.submit")}</button>
        </form>
      </div>
    );
  }

  if (enabled) {
    return (
      <div className="grid gap-4">
        <p>{t(locale, "security.on")}</p>
        {isAdmin ? (
          <p>{t(locale, "security.adminRequired")}</p>
        ) : (
          passwordForm("security.disable", (event) =>
            void run(event, () => authClient.twoFactor.disable({ password: value(event, "password") }), () => {
              setNotice("security.disabled");
              router.refresh();
            }),
          )
        )}
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <p>{t(locale, isAdmin ? "security.adminRequired" : "security.off")}</p>
      {passwordForm("security.enable", (event) => {
        // Read before the await: the event's form is gone afterwards.
        const password = value(event, "password");
        void run(event, async () => {
          const result = await authClient.twoFactor.enable({ password });
          if (result.data && "totpURI" in result.data) setSetup(result.data);
          return result;
        }, () => {});
      })}
    </div>
  );
}
