"use client";

import Link from "next/link";
import { ActionButton, SubmitButton } from "@/components/buttons";
import { type Locale, pick, t } from "@/i18n";
import { createModule, createSection, deleteSection, moveModule, moveSection, updateSection } from "@/server/admin/content";
import { LocalizedInputs, MoveButtons, readLocalized, Status, useAction } from "./catalog-client";
import { Panel, ui } from "./ui";

type Section = { id: string; title: Record<string, string> };
type Mod = { id: string; title: Record<string, string>; kind: string; sectionId: string | null; coverUrl: string | null };

/** Sections (rename, order, delete) and their modules (order, open, create). */
export function ContentEditor({ locale, productId, sections, modules }: {
  locale: Locale; productId: string; sections: Section[]; modules: Mod[];
}) {
  const { busy, msg, run, act } = useAction();
  const name = (v: Record<string, string>) => pick(locale, v) ?? "—";
  const groups = [
    ...sections.map((s) => ({ section: s as Section | null, modules: modules.filter((m) => m.sectionId === s.id) })),
    { section: null, modules: modules.filter((m) => !m.sectionId) },
  ];

  return (
    <div className="grid gap-6">
      <Status locale={locale} msg={msg} />
      {groups.map(({ section, modules: mods }, gi) => (
        <Panel
          key={section?.id ?? "none"}
          title={section ? name(section.title) : t(locale, "catalog.noSection")}
          actions={section && (
            <span className="flex flex-wrap items-center gap-2">
              <MoveButtons
                locale={locale} name={name(section.title)} first={gi === 0} last={gi === sections.length - 1}
                onMove={(dir) => run(() => moveSection({ sectionId: section.id, dir }))}
              />
              <ActionButton
                disabled={busy} className={ui.button}
                onAction={() => confirm(t(locale, "catalog.confirmDeleteSection")) && run(() => deleteSection({ sectionId: section.id }))}
              >
                {t(locale, "catalog.delete")}
              </ActionButton>
            </span>
          )}
        >
          {section && (
            <details className="mb-4">
              <summary className={`cursor-pointer text-sm font-medium ${ui.link}`}>{t(locale, "catalog.rename")}</summary>
              <form
                className="mt-3 grid gap-3"
                action={act((d) => updateSection({ sectionId: section.id, title: readLocalized(d, "title") }))}
              >
                <LocalizedInputs locale={locale} name="title" label={t(locale, "catalog.sectionTitle")} values={section.title} max={80} />
                <SubmitButton disabled={busy} className={ui.primary}>{t(locale, "products.save")}</SubmitButton>
              </form>
            </details>
          )}
          {mods.length === 0 ? <p className={ui.muted}>{t(locale, "catalog.noModules")}</p> : (
            <ol className="grid gap-2">
              {mods.map((m, i) => (
                <li key={m.id} className="flex items-center gap-3 rounded-lg border border-foreground/10 p-2">
                  {m.coverUrl
                    // eslint-disable-next-line @next/next/no-img-element -- signed R2 preview.
                    ? <img src={m.coverUrl} alt="" className="h-16 w-11 shrink-0 rounded-md object-cover" />
                    : <span aria-hidden className="h-16 w-11 shrink-0 rounded-md bg-foreground/5" />}
                  <span className="grid min-w-0 flex-1">
                    <Link href={`/admin/produtos/${productId}/conteudo/${m.id}`} className={`truncate ${ui.link}`}>{name(m.title)}</Link>
                    <span className={ui.muted}>{t(locale, `catalog.kind.${m.kind}` as "catalog.kind.standard")}</span>
                  </span>
                  <MoveButtons
                    locale={locale} name={name(m.title)} first={i === 0} last={i === mods.length - 1}
                    onMove={(dir) => run(() => moveModule({ moduleId: m.id, dir }))}
                  />
                </li>
              ))}
            </ol>
          )}
          <form
            className="mt-4 flex flex-wrap items-end gap-2"
            action={act((d) => createModule({ productId, sectionId: section?.id ?? null, title: { "pt-BR": String(d.get("title") ?? "") } }))}
          >
            <label className={`${ui.label} min-w-60 flex-1`}>{t(locale, "catalog.newModule")}
              <input name="title" required maxLength={120} className={ui.input} />
            </label>
            <SubmitButton disabled={busy} className={ui.button}>{t(locale, "catalog.add")}</SubmitButton>
          </form>
        </Panel>
      ))}
      <Panel title={t(locale, "catalog.newSection")}>
        <form className="grid gap-3" action={act((d) => createSection({ productId, title: readLocalized(d, "title") }))}>
          <LocalizedInputs locale={locale} name="title" label={t(locale, "catalog.sectionTitle")} max={80} />
          <SubmitButton disabled={busy} className={ui.primary}>{t(locale, "catalog.add")}</SubmitButton>
        </form>
      </Panel>
    </div>
  );
}
