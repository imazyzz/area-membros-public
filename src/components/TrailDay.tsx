"use client";

import { useState, useTransition } from "react";
import { type Locale, t } from "@/i18n";
import { focusRing } from "@/lib/utils";
import { saveTrailDay } from "@/server/progress";
import { type Track, usePlayer } from "./AudioPlayer";
import { CheckIcon, PlayIcon } from "./icons";

const SCORES = Array.from({ length: 11 }, (_, n) => n);

/** One trail day: listen, score 0–10 and mark done; saved on the server, reverted when the save fails. */
export function TrailDay({ locale, itemTitle, track, queue, initialDone, initialScore, defaultOpen }: {
  locale: Locale;
  itemTitle: string | null;
  /** Null when there is no file in the member's locale: the day shows "Em breve" without controls. */
  track: Track | null;
  queue: Track[];
  initialDone: boolean;
  initialScore: number | null;
  defaultOpen: boolean;
}) {
  const player = usePlayer();
  const [done, setDone] = useState(initialDone);
  const [score, setScore] = useState(initialScore);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();
  const title = itemTitle ?? t(locale, "item.comingSoon");

  const save = (nextDone: boolean, nextScore: number | null) => {
    const before = { done, score };
    setDone(nextDone);
    setScore(nextScore);
    setFailed(false);
    start(async () => {
      const result = await saveTrailDay(track!.id, nextDone, nextScore).catch(() => ({ ok: false }));
      if (result.ok) return;
      setDone(before.done);
      setScore(before.score);
      setFailed(true);
    });
  };

  return (
    <details open={defaultOpen} className="rounded-2xl bg-surface">
      <summary className={`flex min-h-13 cursor-pointer list-none items-center gap-2.5 rounded-2xl px-3 py-2 text-[15px] ${focusRing}`}>
        <span className="min-w-0 flex-1">{title}</span>
        {done && <span className="text-accent"><CheckIcon /><span className="sr-only">{t(locale, "trail.done")}</span></span>}
      </summary>
      {track ? (
        <div className="grid gap-3 px-3 pb-3.5">
          <button
            type="button"
            aria-label={t(locale, "item.listen", { title })}
            onClick={() => player.toggle(track, queue)}
            className={`inline-flex min-h-11 items-center gap-2 justify-self-start rounded-full border border-foreground/15 px-5 font-semibold ${focusRing}`}
          >
            <PlayIcon />
            {t(locale, "player.play")}
          </button>
          <fieldset className="m-0 grid min-w-0 grid-cols-11 gap-1 border-0 p-0" disabled={pending}>
            <legend className="mb-1.5 text-sm">{t(locale, "trail.scoreLegend")}</legend>
            {SCORES.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={score === n}
                aria-label={t(locale, "trail.score", { n })}
                onClick={() => save(done, score === n ? null : n)}
                className={`min-h-10 rounded-lg border text-[13px] font-semibold tabular-nums ${score === n ? "border-accent bg-accent text-background" : "border-foreground/15"} ${focusRing}`}
              >
                {n}
              </button>
            ))}
          </fieldset>
          <button
            type="button"
            aria-pressed={done}
            aria-label={t(locale, "trail.markDone", { title })}
            disabled={pending}
            onClick={() => save(!done, score)}
            className={`inline-flex min-h-11 items-center gap-2 justify-self-start rounded-full bg-accent px-5 font-semibold text-background disabled:opacity-60 ${focusRing}`}
          >
            {t(locale, "trail.done")}
            {done && <CheckIcon />}
          </button>
          {failed && <p role="alert" className="text-sm">{t(locale, "trail.error")}</p>}
        </div>
      ) : (
        <p className="px-3 pb-3.5 text-sm text-foreground/60">{t(locale, "item.comingSoon")}</p>
      )}
    </details>
  );
}
