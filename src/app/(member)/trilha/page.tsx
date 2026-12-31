import { notFound } from "next/navigation";
import type { Track } from "@/components/AudioPlayer";
import { ModuleCard } from "@/components/ModuleCard";
import { TrailDay } from "@/components/TrailDay";
import { t } from "@/i18n";
import { getMemberCatalog } from "@/server/access";
import { getProgress } from "@/server/progress-read";
import { requireMember } from "@/server/session";
import { BackLink } from "../back-link";

export default async function TrailPage() {
  const { user, product, locale } = await requireMember();
  const trail = (await getMemberCatalog(user.id, product.id, locale)).find((m) => m.kind === "trail");
  if (!trail) notFound();
  if (trail.access.state !== "open") {
    return (
      <div className="grid gap-4">
        <BackLink locale={locale} />
        <ModuleCard locale={locale} module={trail} coverUrl={null} now={new Date()} />
      </div>
    );
  }
  const progress = await getProgress(user.id, trail.items.map((i) => i.id));
  const days = trail.items.map((item) => ({
    item,
    track: item.hasFile && item.title
      ? { id: item.id, title: item.title, positionSec: progress[item.id]?.positionSec ?? 0, completed: false, manualDone: true }
      : null,
  }));
  const queue = days.flatMap((d) => (d.track ? [d.track] : [])) satisfies Track[];
  const today = days.find((d) => !progress[d.item.id]?.completed)?.item.id;
  // Titles are "Dia N · <semana>": consecutive days with the same suffix form one week.
  const weeks: { name: string; days: typeof days }[] = [];
  for (const day of days) {
    const name = day.item.title?.split(" · ")[1] ?? "";
    if (weeks.at(-1)?.name !== name) weeks.push({ name, days: [] });
    weeks.at(-1)!.days.push(day);
  }
  return (
    <div className="grid gap-4">
      <BackLink locale={locale} />
      <h1 className="font-heading text-3xl">{trail.title ?? t(locale, "item.comingSoon")}</h1>
      {trail.description && <p className="text-foreground/70">{trail.description}</p>}
      {weeks.map((week, w) => (
        <section key={`${w}-${week.name}`} className="grid gap-1.5">
          <h2 className="mt-2 font-heading text-xl">{t(locale, "trail.week", { n: w + 1, name: week.name })}</h2>
          {week.days.map(({ item, track }) => (
            <TrailDay
              key={item.id}
              locale={locale}
              itemTitle={item.title}
              track={track}
              queue={queue}
              initialDone={progress[item.id]?.completed ?? false}
              initialScore={progress[item.id]?.score ?? null}
              defaultOpen={item.id === today}
            />
          ))}
        </section>
      ))}
    </div>
  );
}
