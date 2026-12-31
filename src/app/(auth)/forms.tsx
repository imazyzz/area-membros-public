"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { LOCALES, t, type MessageKey } from "@/i18n";
import { authClient } from "@/lib/auth-client";

// No member yet on these pages, so the default locale.
const tr = (key: MessageKey) => t(LOCALES[0], key);
const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function Field({ name, label, type, autoComplete, inputMode }: {
  name: string; label: MessageKey; type: string; autoComplete: string; inputMode?: "numeric";
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      {tr(label)}
      <input
        name={name} type={type} autoComplete={autoComplete} inputMode={inputMode} required
        minLength={type === "password" && autoComplete === "new-password" ? 6 : undefined}
        className={`rounded border border-foreground/30 bg-surface px-3 py-2 text-base ${focus}`}
      />
    </label>
  );
}

function Shell({ title, children }: { title: MessageKey; children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 p-6">
      <h1 className="font-heading text-2xl">{tr(title)}</h1>
      {children}
    </main>
  );
}

function Submit({ label, busy }: { label: MessageKey; busy: boolean }) {
  return (
    <button type="submit" disabled={busy} aria-busy={busy || undefined} className={`rounded bg-accent px-4 py-2 font-medium text-background disabled:opacity-60 ${focus}`}>
      {tr(label)}
    </button>
  );
}

const Alert = ({ message }: { message: MessageKey | null }) =>
  message ? <p role="alert" className="text-sm">{tr(message)}</p> : null;

const field = (event: FormEvent<HTMLFormElement>, name: string) =>
  String(new FormData(event.currentTarget).get(name) ?? "");

export function SignInForm({ blocked, forgot }: { blocked: boolean; forgot: boolean }) {
  const [step, setStep] = useState<"password" | "totp">("password");
  const [error, setError] = useState<MessageKey | null>(blocked ? "auth.blocked" : null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = step === "password"
      ? await authClient.signIn.email({ email: field(event, "email"), password: field(event, "password") })
      : await authClient.twoFactor.verifyTotp({ code: field(event, "code") });
    // Stays busy on success until the redirect lands.
    if (result.error) { setBusy(false); return setError(result.error.code === "ACCOUNT_BLOCKED" ? "auth.blocked" : "auth.error"); }
    if (result.data && "twoFactorRedirect" in result.data && result.data.twoFactorRedirect) { setBusy(false); return setStep("totp"); }
    if (result.data && "redirect" in result.data && result.data.redirect) return;
    router.replace("/");
    router.refresh();
  }

  return (
    <Shell title="auth.signIn.title">
      <form onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-4">
        {step === "password" ? (
          <>
            <Field name="email" label="auth.email" type="email" autoComplete="email" />
            <Field name="password" label="auth.password" type="password" autoComplete="current-password" />
          </>
        ) : (
          <Field name="code" label="auth.totp" type="text" autoComplete="one-time-code" inputMode="numeric" />
        )}
        <Alert message={error} />
        <Submit label={step === "password" ? "auth.signIn" : "auth.totp.submit"} busy={busy} />
      </form>
      {forgot && <a href="/esqueci" className={`text-sm underline ${focus}`}>{tr("auth.forgot.link")}</a>}
    </Shell>
  );
}

export function ForgotForm() {
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    const redirectTo = `${window.location.origin}/redefinir-senha`;
    // Same message whatever happens, so the page never reveals whether the e-mail exists.
    await authClient.requestPasswordReset({ email: field(event, "email"), redirectTo });
    setBusy(false);
    setSent(true);
  }

  return (
    <Shell title="auth.forgot.title">
      {sent ? (
        <p role="status">{tr("auth.forgot.sent")}</p>
      ) : (
        <form onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-4">
          <Field name="email" label="auth.email" type="email" autoComplete="email" />
          <Submit label="auth.forgot.submit" busy={busy} />
        </form>
      )}
    </Shell>
  );
}

export function PasswordForm({ token, title }: { token: string | null; title: MessageKey }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "invalid" | "failed">(token ? "idle" : "invalid");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setState("busy");
    const { error } = await authClient.resetPassword({ newPassword: field(event, "password"), token });
    setState(!error ? "done" : error.code === "INVALID_TOKEN" ? "invalid" : "failed");
  }

  if (state === "done") {
    return (
      <Shell title={title}>
        <p role="status">{tr("auth.passwordSaved")}</p>
        <a href="/entrar" className={`underline ${focus}`}>{tr("auth.signIn")}</a>
      </Shell>
    );
  }
  return (
    <Shell title={title}>
      <form onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-4">
        <Field name="password" label="auth.newPassword" type="password" autoComplete="new-password" />
        <Alert message={state === "invalid" ? "auth.invalidToken" : state === "failed" ? "auth.error" : null} />
        <Submit label="auth.savePassword" busy={state === "busy" || !token} />
      </form>
    </Shell>
  );
}
