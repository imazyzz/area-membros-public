"use client";

import { useState } from "react";
import { type Locale, t } from "@/i18n";
import { cn, focusRing } from "@/lib/utils";
import { saveProgress } from "@/server/progress";
import { CheckIcon } from "./icons";

/** Embedded video (URL already normalized by toEmbedUrl on save) plus a manual "done" toggle. */
export function VideoItem({ locale, id, title, src, initialDone }: {
  locale: Locale;
  id: string;
  title: string;
  src: string;
  initialDone: boolean;
}) {
  const [done, setDone] = useState(initialDone);
  const [error, setError] = useState(false);
  return (
    <div className="grid gap-2 rounded-2xl border border-foreground/10 bg-surface p-3">
      <h2 className="font-medium">{title}</h2>
      <iframe
        src={src}
        title={title}
        loading="lazy"
        allow="fullscreen; picture-in-picture; encrypted-media"
        referrerPolicy="strict-origin-when-cross-origin"
        className="aspect-video w-full rounded-xl bg-background"
      />
      <button
        type="button"
        aria-pressed={done}
        disabled={done}
        onClick={() => {
          // Optimistic; completion only moves forward (saveProgress keeps completed = true).
          setDone(true);
          setError(false);
          void saveProgress(id, 0, true).catch(() => ({ ok: false })).then((res) => {
            if (!res.ok) { setDone(false); setError(true); }
          });
        }}
        className={cn(
          "inline-flex min-h-11 items-center gap-2 justify-self-start rounded-full px-4 text-sm font-semibold",
          done ? "bg-accent/15 text-accent" : "bg-accent text-background",
          focusRing,
        )}
      >
        {done && <CheckIcon />}
        {t(locale, done ? "item.watched" : "item.markWatched")}
      </button>
      {error && <p role="alert" className="text-sm">{t(locale, "trail.error")}</p>}
    </div>
  );
}
