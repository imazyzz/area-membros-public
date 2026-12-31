"use client";

import { useEffect, useRef, useState } from "react";
import { cn, focusRing } from "@/lib/utils";
import type { HomeBanner } from "@/server/catalog-home";
import { ChevronIcon } from "../icons";

const AUTOPLAY_MS = 6000;

/** Scroll-snap carousel. Autoplay only without reduced motion, and paused while hovered or focused. */
export function BannerCarousel({ banners, labels }: {
  banners: HomeBanner[];
  labels: { region: string; prev: string; next: string; goTo: string; newTab: string };
}) {
  const track = useRef<HTMLUListElement>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const many = banners.length > 1;

  const go = (i: number) => {
    const el = track.current;
    if (!el) return;
    const n = (i + banners.length) % banners.length;
    el.scrollTo({ left: n * el.clientWidth, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };

  useEffect(() => {
    if (!many || paused || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => go(index + 1), AUTOPLAY_MS);
    return () => clearInterval(id);
  });

  if (banners.length === 0) return null;
  return (
    <section
      aria-roledescription="carousel"
      aria-label={labels.region}
      className="relative"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <ul
        ref={track}
        onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
        className="flex snap-x snap-mandatory overflow-x-auto rounded-2xl [scrollbar-width:none]"
      >
        {banners.map((b) => {
          const picture = (
            <picture>
              {b.mobileImageUrl && <source media="(max-width: 767px)" srcSet={b.mobileImageUrl} />}
              <img src={b.imageUrl} alt={b.alt} className={cn("w-full object-cover", b.mobileImageUrl ? "aspect-[4/5] md:aspect-[39/10]" : "aspect-[39/10]")} />
            </picture>
          );
          return (
            <li key={b.id} className="w-full shrink-0 snap-start">
              {b.href ? (
                <a href={b.href} target="_blank" rel="noopener noreferrer" className={`block rounded-2xl ${focusRing}`}>
                  {picture}
                  <span className="sr-only"> ({labels.newTab})</span>
                </a>
              ) : picture}
            </li>
          );
        })}
      </ul>
      {many && (
        <>
          {(["left", "right"] as const).map((dir) => (
            <button
              key={dir}
              type="button"
              aria-label={dir === "left" ? labels.prev : labels.next}
              onClick={() => go(index + (dir === "left" ? -1 : 1))}
              className={cn(
                "absolute top-1/2 hidden size-10 -translate-y-1/2 place-items-center rounded-full bg-background/70 text-foreground hover:bg-background md:grid",
                dir === "left" ? "left-3" : "right-3",
                focusRing,
              )}
            >
              <ChevronIcon dir={dir} />
            </button>
          ))}
          <div className="mt-3 flex justify-center gap-1">
            {banners.map((b, i) => (
              <button
                key={b.id}
                type="button"
                aria-label={labels.goTo.replace("{n}", String(i + 1))}
                aria-current={i === index ? "true" : undefined}
                onClick={() => go(i)}
                className={`grid size-6 place-items-center rounded-full ${focusRing}`}
              >
                <span className={cn("block h-1.5 rounded-full transition-all", i === index ? "w-5 bg-accent" : "w-1.5 bg-foreground/30")} />
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
