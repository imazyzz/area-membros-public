"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { type Locale, type MessageKey, t } from "@/i18n";
import { focusRing } from "@/lib/utils";
import { cancelMySubscription } from "@/server/subscriptions";

const button = `min-h-11 w-full rounded-xl border border-foreground/20 px-4 text-base ${focusRing}`;

/** Retention dialog: "keep" and "cancel anyway" are both full buttons, one click each. No guilt, no threats. */
export function CancelSubscriptionDialog({ locale, subscriptionId, upcomingTitles }: {
  locale: Locale;
  subscriptionId: string;
  /** Up to 3 titles of monthly modules not yet released; empty gives the generic line. */
  upcomingTitles: string[];
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<MessageKey | null>(null);
  const [accessUntil, setAccessUntil] = useState<Date | null>(null);
  const doneRef = useRef<HTMLParagraphElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (accessUntil) doneRef.current?.focus();
  }, [accessUntil]);

  const open = () => {
    setError(null);
    ref.current?.showModal();
    keepRef.current?.focus();
  };

  const confirm = () => {
    if (pending) return;
    start(async () => {
      const result = await cancelMySubscription(subscriptionId).catch((): { error: MessageKey } => ({ error: "cancel.failed" }));
      if ("error" in result) return setError(result.error);
      ref.current?.close();
      setAccessUntil(result.accessUntil);
    });
  };

  return (
    <>
      <p role="status" ref={doneRef} tabIndex={-1} className="outline-none">
        {accessUntil && t(locale, "cancel.accessUntil", { date: new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(accessUntil) })}
      </p>
      {!accessUntil && (
        <button type="button" className={button} onClick={open}>
          {t(locale, "cancel.button")}
        </button>
      )}
      <dialog ref={ref} aria-labelledby={`cancel-${subscriptionId}`} className="m-auto w-[min(92vw,28rem)] rounded-[20px] bg-surface p-5 text-foreground backdrop:bg-black/50">
        <div className="grid gap-3">
          <h2 id={`cancel-${subscriptionId}`} className="font-heading text-xl">{t(locale, "cancel.title")}</h2>
          {upcomingTitles.length ? (
            <>
              <p>{t(locale, "cancel.upcoming")}</p>
              <ul className="list-disc pl-5">{upcomingTitles.map((title) => <li key={title}>{title}</li>)}</ul>
            </>
          ) : (
            <p>{t(locale, "cancel.noUpcoming")}</p>
          )}
          {error && <p role="alert">{t(locale, error)}</p>}
          <button type="button" ref={keepRef} className={`${button} bg-accent text-background`} onClick={() => ref.current?.close()}>
            {t(locale, "cancel.keep")}
          </button>
          <button type="button" aria-disabled={pending} aria-busy={pending || undefined} className={button} onClick={confirm}>
            {t(locale, "cancel.confirm")}
          </button>
        </div>
      </dialog>
    </>
  );
}
