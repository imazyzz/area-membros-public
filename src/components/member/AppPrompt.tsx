"use client";

import { useEffect, useRef, useState } from "react";
import { cn, focusRing } from "@/lib/utils";
import { savePushSubscription } from "@/server/push";

type Mode = "none" | "install" | "ios" | "notify" | "denied" | "failed";
type InstallEvent = Event & { prompt: () => Promise<void> };
export type AppPromptLabels = Record<
  "installTitle" | "installText" | "install" | "iosText" | "later" | "notifyTitle" | "notifyText" | "notify" | "notifyDenied" | "notifyFailed",
  string
>;

const DISMISS_KEY = "install-dismissed-at";
const DISMISS_MS = 7 * 86_400_000;

const standalone = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const keyBytes = (b64url: string) => Uint8Array.from(atob(b64url.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/**
 * In the browser: an install card (Android button / iPhone instructions), dismissible for 7 days.
 * In the installed app: a card that stays until notifications are enabled, then disappears for good.
 */
export function AppPrompt({ vapidKey, labels }: { vapidKey: string | undefined; labels: AppPromptLabels }) {
  const [mode, setMode] = useState<Mode>("none");
  const [busy, setBusy] = useState(false);
  const deferred = useRef<InstallEvent | null>(null);

  // Browser-only checks (display mode, permission, storage, UA), so the mode is set after mount.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.register("/sw.js");
    if (standalone()) {
      if (!vapidKey || !("PushManager" in window) || !("Notification" in window)) return;
      if (Notification.permission === "denied") return setMode("denied");
      void navigator.serviceWorker.ready
        .then((reg) => reg.pushManager.getSubscription())
        .then((sub) => { if (!sub || Notification.permission !== "granted") setMode("notify"); });
      return;
    }
    if (Date.now() - Number(localStorage.getItem(DISMISS_KEY) ?? 0) < DISMISS_MS) return;
    if (/iphone|ipad|ipod/i.test(navigator.userAgent)) return setMode("ios");
    const onPrompt = (e: Event) => { e.preventDefault(); deferred.current = e as InstallEvent; setMode("install"); };
    const onInstalled = () => setMode("none");
    addEventListener("beforeinstallprompt", onPrompt);
    addEventListener("appinstalled", onInstalled);
    return () => { removeEventListener("beforeinstallprompt", onPrompt); removeEventListener("appinstalled", onInstalled); };
  }, [vapidKey]);
  /* eslint-enable react-hooks/set-state-in-effect */

  async function enable() {
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission === "denied") return setMode("denied");
      if (permission !== "granted") return;
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription())
        ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidKey!) }));
      setMode((await savePushSubscription(sub.toJSON())).ok ? "none" : "failed");
    } catch {
      setMode("failed");
    } finally {
      setBusy(false);
    }
  }

  if (mode === "none") return null;
  const notify = mode === "notify" || mode === "failed" || mode === "denied";
  const btn = `inline-flex min-h-11 items-center justify-center rounded-full px-5 text-sm font-semibold ${focusRing}`;
  return (
    <section
      aria-label={notify ? labels.notifyTitle : labels.installTitle}
      className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border border-accent/30 bg-accent/10 p-4"
    >
      <div className="grid min-w-0 flex-1 basis-60 gap-0.5">
        <h2 className="font-semibold">{notify ? labels.notifyTitle : labels.installTitle}</h2>
        <p className="text-sm text-foreground/75" role={mode === "failed" || mode === "denied" ? "alert" : undefined}>
          {mode === "denied" ? labels.notifyDenied
            : mode === "failed" ? labels.notifyFailed
            : notify ? labels.notifyText
            : mode === "ios" ? labels.iosText
            : labels.installText}
        </p>
      </div>
      <div className="flex gap-2">
        {(mode === "notify" || mode === "failed") && (
          <button type="button" disabled={busy} aria-busy={busy || undefined} onClick={() => void enable()} className={cn(btn, "bg-accent text-background disabled:opacity-60")}>
            {labels.notify}
          </button>
        )}
        {mode === "install" && (
          <button
            type="button"
            onClick={() => void deferred.current?.prompt().then(() => setMode("none"))}
            className={cn(btn, "bg-accent text-background")}
          >
            {labels.install}
          </button>
        )}
        {(mode === "install" || mode === "ios") && (
          <button
            type="button"
            onClick={() => { localStorage.setItem(DISMISS_KEY, String(Date.now())); setMode("none"); }}
            className={cn(btn, "text-foreground/70 hover:text-foreground")}
          >
            {labels.later}
          </button>
        )}
      </div>
    </section>
  );
}
