"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { type Locale, t } from "@/i18n";
import { focusRing } from "@/lib/utils";
import { saveProgress } from "@/server/progress";
import { BackIcon, ForwardIcon, NextIcon, PauseIcon, PlayIcon } from "./icons";

/** `manualDone`: trail days, whose completion only the member sets ("Feito"); the player never marks them. */
export type Track = { id: string; title: string; positionSec: number; completed: boolean; manualDone?: boolean };
type Saved = { positionSec: number; completed: boolean };
type Player = {
  currentId: string | null;
  playing: boolean;
  toggle: (track: Track, queue: Track[]) => void;
  /** Completed state including what was heard in this visit. */
  heard: (track: Track) => boolean;
};

const RATES = [1, 1.25, 1.5, 2];
const SAVE_EVERY_MS = 15_000;
const MAX_RETRIES = 2;
const fileUrl = (id: string) => `/api/files/${id}`;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const PlayerContext = createContext<Player | null>(null);

export function usePlayer(): Player {
  const player = useContext(PlayerContext);
  if (!player) throw new Error("usePlayer outside PlayerProvider");
  return player;
}

/** One audio element for the whole member area, fixed at the bottom; survives navigation inside the layout. */
export function PlayerProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const audio = useRef<HTMLAudioElement>(null);
  const track = useRef<Track | null>(null);
  const resumeAt = useRef(0);
  const lastPos = useRef(0);
  const lastSave = useRef(0);
  const retries = useRef(0);
  const [current, setCurrent] = useState<Track | null>(null);
  const [queue, setQueue] = useState<Track[]>([]);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState(1);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState<Record<string, Saved>>({});
  const tr = (key: Parameters<typeof t>[1], vars?: Record<string, string | number>) => t(locale, key, vars);

  const save = useCallback((completed: boolean) => {
    const a = audio.current;
    const tk = track.current;
    if (!a || !tk) return;
    const positionSec = completed ? 0 : a.currentTime;
    const heard = completed && !tk.manualDone;
    lastSave.current = Date.now();
    setSaved((s) => ({ ...s, [tk.id]: { positionSec, completed: heard || (s[tk.id]?.completed ?? tk.completed) } }));
    saveProgress(tk.id, positionSec, heard).catch(() => undefined);
  }, []);

  const load = useCallback((next: Track, list: Track[]) => {
    const a = audio.current;
    if (!a) return;
    if (track.current && a.currentTime > 0 && !a.ended) save(false);
    const s = saved[next.id];
    resumeAt.current = (s?.completed ?? next.completed) ? 0 : (s?.positionSec ?? next.positionSec);
    lastPos.current = resumeAt.current;
    lastSave.current = Date.now();
    retries.current = 0;
    track.current = next;
    setCurrent(next);
    setQueue(list);
    setFailed(false);
    setTime(0);
    setDuration(0);
    a.src = fileUrl(next.id);
    a.play().catch(() => undefined);
  }, [save, saved]);

  const toggle = useCallback((next: Track, list: Track[]) => {
    const a = audio.current;
    if (!a) return;
    if (track.current?.id !== next.id) load(next, list);
    else if (a.paused) a.play().catch(() => undefined);
    else a.pause();
  }, [load]);

  const value = useMemo<Player>(() => ({
    currentId: current?.id ?? null,
    playing,
    toggle,
    heard: (tk) => saved[tk.id]?.completed ?? tk.completed,
  }), [current, playing, toggle, saved]);

  const nextTrack = current ? queue[queue.findIndex((q) => q.id === current.id) + 1] : undefined;
  const skip = (s: number) => {
    const a = audio.current;
    if (a?.duration) a.currentTime = Math.min(Math.max(0, a.currentTime + s), a.duration - 0.5);
  };
  // Signed URLs expire after 300 s: fetch a fresh redirect and seek back to where it was.
  const recover = () => {
    const a = audio.current;
    const tk = track.current;
    if (!a || !tk) return;
    if (retries.current >= MAX_RETRIES) return setFailed(true);
    retries.current += 1;
    const wasPlaying = !a.paused;
    resumeAt.current = lastPos.current;
    a.src = `${fileUrl(tk.id)}?r=${Date.now()}`;
    if (wasPlaying) a.play().catch(() => undefined);
  };
  const changeRate = () => {
    const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length] ?? 1;
    setRate(next);
    if (audio.current) audio.current.defaultPlaybackRate = audio.current.playbackRate = next;
  };
  const button = `grid size-11 shrink-0 place-items-center rounded-full disabled:opacity-35 ${focusRing}`;

  return (
    <PlayerContext.Provider value={value}>
      {children}
      {current && <div aria-hidden className="h-36" />}
      <audio
        ref={audio}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const a = e.currentTarget;
          setDuration(a.duration);
          a.playbackRate = rate;
          if (resumeAt.current > 0 && resumeAt.current < a.duration - 5) a.currentTime = resumeAt.current;
          resumeAt.current = 0;
        }}
        onTimeUpdate={(e) => {
          const a = e.currentTarget;
          setTime(a.currentTime);
          if (a.currentTime > 0) lastPos.current = a.currentTime;
          if (!a.paused && Date.now() - lastSave.current >= SAVE_EVERY_MS) save(false);
        }}
        onPlay={() => setPlaying(true)}
        onPlaying={() => {
          // Retries count consecutive failures only: a long track may expire its URL many times.
          retries.current = 0;
          setFailed(false);
        }}
        onPause={(e) => {
          setPlaying(false);
          // `ended` saves its own row; a reload at 0 s would overwrite the resume point.
          if (!e.currentTarget.ended && e.currentTarget.currentTime > 0) save(false);
        }}
        onEnded={() => {
          save(true);
          if (nextTrack) load(nextTrack, queue);
        }}
        onError={recover}
        onStalled={recover}
      />
      {current && (
        <section
          aria-label={tr("player.label")}
          className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 border-t border-foreground/10 bg-surface/95 pt-2.5 pb-2.5 backdrop-blur md:bottom-0 md:left-(--sb) md:pb-[max(10px,env(safe-area-inset-bottom))]"
        >
          <div className="mx-auto w-full max-w-3xl px-4">
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 truncate font-medium">{current.title}</p>
              <button type="button" className={button} aria-label={tr("player.back")} onClick={() => skip(-15)}><BackIcon /></button>
              <button
                type="button"
                className={`${button} size-12 bg-accent text-background`}
                aria-label={tr(playing ? "player.pause" : "player.play")}
                onClick={() => toggle(current, queue)}
              >
                {playing ? <PauseIcon size={22} /> : <PlayIcon size={22} />}
              </button>
              <button type="button" className={button} aria-label={tr("player.forward")} onClick={() => skip(15)}><ForwardIcon /></button>
              <button type="button" className={button} aria-label={tr("player.next")} disabled={!nextTrack} onClick={() => nextTrack && load(nextTrack, queue)}>
                <NextIcon />
              </button>
            </div>
            <div className="mt-1.5 flex items-center gap-2.5 text-xs text-foreground/70 tabular-nums">
              <span>{clock(time)}</span>
              <input
                type="range"
                min={0}
                max={Math.floor(duration) || 0}
                step={1}
                value={Math.floor(time)}
                aria-label={tr("player.seek")}
                aria-valuetext={`${clock(time)} / ${clock(duration)}`}
                onChange={(e) => { if (audio.current) audio.current.currentTime = Number(e.currentTarget.value); }}
                className={`h-7 min-w-0 flex-1 accent-(--accent) ${focusRing}`}
              />
              <span>{clock(duration)}</span>
              <button
                type="button"
                aria-label={tr("player.speed", { v: rate })}
                onClick={changeRate}
                className={`h-8 min-w-11 rounded-full border border-foreground/20 px-2 font-semibold text-foreground ${focusRing}`}
              >
                {rate}x
              </button>
            </div>
            {failed && <p role="alert" className="mt-1 text-sm">{tr("player.error")}</p>}
          </div>
        </section>
      )}
    </PlayerContext.Provider>
  );
}
