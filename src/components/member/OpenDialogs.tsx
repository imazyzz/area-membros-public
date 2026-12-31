"use client";

import { useEffect, useRef, useState } from "react";
import { cn, focusRing } from "@/lib/utils";

export type OpenDialog = {
  /** Stable per content: a dialog shows once per browser session (tab) for each id. */
  id: string;
  title: string;
  body: string | null;
  imageUrl: string | null;
  list: string[];
  action: { label: string; href: string | null };
};

const seenKey = (id: string) => `dialog-seen:${id}`;

/** Modal queue shown when the member opens the app: each dialog once per session, one after the other. */
export function OpenDialogs({ dialogs, labels }: { dialogs: OpenDialog[]; labels: { close: string; newTab: string } }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [queue, setQueue] = useState<OpenDialog[]>([]);
  const current = queue[0];

  // sessionStorage only exists in the browser, so the queue is built after mount.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads browser-only storage once on mount.
    setQueue(dialogs.filter((d) => !sessionStorage.getItem(seenKey(d.id))));
  }, [dialogs]);

  useEffect(() => {
    if (current && !ref.current?.open) ref.current?.showModal();
  }, [current]);

  if (!current) return null;
  const close = () => {
    sessionStorage.setItem(seenKey(current.id), "1");
    ref.current?.close();
    setQueue((q) => q.slice(1));
  };
  const btn = `inline-flex min-h-12 w-full items-center justify-center rounded-full px-5 font-semibold ${focusRing}`;
  return (
    <dialog
      ref={ref}
      aria-labelledby="open-dialog-title"
      onCancel={(e) => { e.preventDefault(); close(); }}
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}
      className="m-auto w-[min(28rem,calc(100%-2rem))] overflow-hidden rounded-3xl border border-foreground/10 bg-surface p-0 text-foreground backdrop:bg-black/70 backdrop:backdrop-blur-sm"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed R2 URL. */}
      {current.imageUrl && <img src={current.imageUrl} alt="" className="aspect-video w-full object-cover" />}
      <div className="grid gap-4 p-6">
        <h2 id="open-dialog-title" className="font-heading text-2xl leading-tight">{current.title}</h2>
        {current.body && <p className="whitespace-pre-line text-foreground/80">{current.body}</p>}
        {current.list.length > 0 && (
          <ul className="grid gap-2">
            {current.list.map((line) => (
              <li key={line} className="rounded-xl border border-accent/30 bg-accent/10 px-4 py-3 text-sm font-medium">{line}</li>
            ))}
          </ul>
        )}
        <div className="grid gap-2">
          {current.action.href ? (
            <a href={current.action.href} target="_blank" rel="noopener noreferrer" onClick={close} className={cn(btn, "bg-accent text-background")}>
              {current.action.label}
              <span className="sr-only"> ({labels.newTab})</span>
            </a>
          ) : (
            <button type="button" onClick={close} className={cn(btn, "bg-accent text-background")}>{current.action.label}</button>
          )}
          {current.action.href && (
            <button type="button" onClick={close} className={cn(btn, "text-foreground/70 hover:text-foreground")}>{labels.close}</button>
          )}
        </div>
      </div>
    </dialog>
  );
}
