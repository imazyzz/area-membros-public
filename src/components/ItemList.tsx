"use client";

import { type Locale, t } from "@/i18n";
import { focusRing } from "@/lib/utils";
import type { CatalogItem } from "@/server/access/catalog";
import type { ItemProgress } from "@/server/progress-read";
import { type Track, usePlayer } from "./AudioPlayer";
import { CheckIcon, DocIcon, PauseIcon, PlayIcon } from "./icons";
import { VideoItem } from "./VideoItem";

const row = "flex min-h-13 w-full items-center gap-3 rounded-2xl px-3 py-2 text-left text-[15px] leading-snug";

/** Module items in order: links/PDF open in a new tab, XLSX downloads, audio plays, video embeds; missing source = "Em breve". */
export function ItemList({ locale, items, progress }: {
  locale: Locale;
  items: CatalogItem[];
  progress: Record<string, ItemProgress>;
}) {
  const player = usePlayer();
  const queue: Track[] = items
    .filter((i) => i.type === "audio" && i.hasFile && i.title)
    .map((i) => ({ id: i.id, title: i.title!, positionSec: progress[i.id]?.positionSec ?? 0, completed: progress[i.id]?.completed ?? false }));

  return (
    <ol className="grid gap-1">
      {items.map((item) => {
        const track = queue.find((q) => q.id === item.id);
        if (!item.hasFile || !item.title) {
          return (
            <li key={item.id} className={`${row} text-foreground/60`}>
              <span className="flex-1">{item.title ?? t(locale, "item.comingSoon")}</span>
              <span className="text-xs">{t(locale, "item.comingSoon")}</span>
            </li>
          );
        }
        if (item.type === "video") {
          return item.videoUrl ? (
            <li key={item.id} className="py-1">
              <VideoItem locale={locale} id={item.id} title={item.title} src={item.videoUrl} initialDone={item.done} />
            </li>
          ) : null;
        }
        if (item.type === "link") {
          return item.externalUrl ? (
            <li key={item.id} className="py-1">
              <a href={item.externalUrl} target="_blank" rel="noopener noreferrer" className={`${row} border border-accent bg-accent/10 font-semibold ${focusRing}`}>
                <span className="min-w-0 flex-1 break-words">{item.title}</span>
                <span aria-hidden="true">↗</span>
                <span className="sr-only">({t(locale, "item.newTab")})</span>
              </a>
            </li>
          ) : null;
        }
        if (item.type === "pdf" || item.type === "xlsx") {
          return (
            <li key={item.id}>
              <a href={`/api/files/${item.id}`} target="_blank" rel="noopener noreferrer" className={`${row} border border-foreground/10 bg-surface ${focusRing}`}>
                <span className="text-accent"><DocIcon /></span>
                <span className="flex-1">{t(locale, item.type === "xlsx" ? "item.downloadXlsx" : "item.openPdf")} · {item.title}</span>
                <span className="sr-only">({t(locale, "item.newTab")})</span>
              </a>
            </li>
          );
        }
        if (!track) return null;
        const active = player.currentId === item.id;
        const playing = active && player.playing;
        const heard = player.heard(track);
        const label = t(locale, playing ? "item.pause" : "item.listen", { title: item.title });
        return (
          <li key={item.id}>
            <button
              type="button"
              aria-label={heard ? `${label} (${t(locale, "item.heard")})` : label}
              onClick={() => player.toggle(track, queue)}
              className={`${row} ${active ? "bg-accent/15" : "bg-surface"} ${focusRing}`}
            >
              <span className="w-6 shrink-0 text-[13px] font-semibold text-accent tabular-nums">
                {String(queue.indexOf(track) + 1).padStart(2, "0")}
              </span>
              <span className="min-w-0 flex-1">{item.title}</span>
              <span className={`grid size-8 shrink-0 place-items-center rounded-full ${active ? "bg-accent text-background" : "bg-foreground/10"} ${heard && !active ? "text-accent" : ""}`}>
                {playing ? <PauseIcon /> : heard && !active ? <CheckIcon /> : <PlayIcon />}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
