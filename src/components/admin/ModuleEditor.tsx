"use client";

import { useRouter } from "next/navigation";
import { ActionButton, SubmitButton } from "@/components/buttons";
import { type Locale, pick, t } from "@/i18n";
import { deleteModule, setModuleCover, updateModule } from "@/server/admin/content";
import { LocalizedInputs, readLocalized, Status, UploadField, useAction } from "./catalog-client";
import { Panel, ui } from "./ui";

const KINDS = ["standard", "bonus", "trail", "monthly"] as const;

type Props = {
  locale: Locale;
  productId: string;
  module: {
    id: string; title: Record<string, string>; description: Record<string, string>; kind: string;
    sectionId: string | null; releasedAt: string | null; dripDays: number | null;
  };
  coverUrl: string | null;
  sections: { id: string; title: Record<string, string> }[];
  offerables: { id: string; name: string; kind: string }[];
  linkedOfferableIds: string[];
};

/** Module details, unlocking offers, cover and delete. */
export function ModuleEditor({ locale, productId, module: m, coverUrl, sections, offerables, linkedOfferableIds }: Props) {
  const router = useRouter();
  const { busy, msg, run } = useAction();

  async function save(d: FormData) {
    const released = String(d.get("releasedAt") ?? "");
    const drip = String(d.get("dripDays") ?? "");
    await run(() => updateModule({
      moduleId: m.id,
      title: readLocalized(d, "title"),
      description: readLocalized(d, "description"),
      kind: d.get("kind"),
      sectionId: d.get("sectionId") || null,
      // datetime-local has no zone: read it in the admin's own timezone.
      releasedAt: released ? new Date(released).toISOString() : null,
      dripDays: drip ? Number(drip) : null,
      offerableIds: d.getAll("offerableIds").map(String),
    }));
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
      <form action={save} className="grid content-start gap-6">
        <Panel title={t(locale, "catalog.details")}>
          <div className="grid gap-4">
            <LocalizedInputs locale={locale} name="title" label={t(locale, "catalog.title")} values={m.title} max={120} />
            <LocalizedInputs locale={locale} name="description" label={t(locale, "catalog.description")} values={m.description} max={600} multiline />
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={ui.label}>{t(locale, "catalog.kind")}
                <select name="kind" defaultValue={m.kind} className={ui.input}>
                  {KINDS.map((k) => <option key={k} value={k}>{t(locale, `catalog.kind.${k}`)}</option>)}
                </select>
              </label>
              <label className={ui.label}>{t(locale, "catalog.section")}
                <select name="sectionId" defaultValue={m.sectionId ?? ""} className={ui.input}>
                  <option value="">{t(locale, "catalog.noSection")}</option>
                  {sections.map((s) => <option key={s.id} value={s.id}>{pick(locale, s.title) ?? "—"}</option>)}
                </select>
              </label>
              <label className={ui.label}>{t(locale, "catalog.releasedAt")}
                <input
                  type="datetime-local" name="releasedAt" className={ui.input}
                  // Server and browser timezones may differ; the browser value wins.
                  suppressHydrationWarning
                  defaultValue={m.releasedAt ? toLocalInput(new Date(m.releasedAt)) : ""}
                />
                <span className="text-xs font-normal text-foreground/60">{t(locale, "catalog.releasedAtHint")}</span>
              </label>
              <label className={ui.label}>{t(locale, "catalog.dripDays")}
                <input type="number" name="dripDays" min={1} max={365} defaultValue={m.dripDays ?? ""} className={ui.input} />
                <span className="text-xs font-normal text-foreground/60">{t(locale, "catalog.dripDaysHint")}</span>
              </label>
            </div>
          </div>
        </Panel>
        <Panel title={t(locale, "catalog.unlockedBy")}>
          {offerables.length === 0 ? <p className={ui.muted}>{t(locale, "catalog.noOfferables")}</p> : (
            <fieldset className="grid gap-1 sm:grid-cols-2">
              <legend className="sr-only">{t(locale, "catalog.unlockedBy")}</legend>
              {offerables.map((o) => (
                <label key={o.id} className={ui.check}>
                  <input type="checkbox" name="offerableIds" value={o.id} defaultChecked={linkedOfferableIds.includes(o.id)} />
                  {o.name} <span className={ui.muted}>({o.kind})</span>
                </label>
              ))}
            </fieldset>
          )}
          <p className="mt-2 text-xs text-foreground/60">{t(locale, "catalog.unlockedByHint")}</p>
        </Panel>
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton disabled={busy} className={ui.primary}>{t(locale, "products.save")}</SubmitButton>
          <Status locale={locale} msg={msg} />
        </div>
      </form>
      <div className="grid content-start gap-6">
        <Panel title={t(locale, "catalog.cover")}>
          <div className="grid gap-3">
            {coverUrl
              // eslint-disable-next-line @next/next/no-img-element -- signed R2 preview.
              ? <img src={coverUrl} alt="" className="aspect-[2/3] w-full rounded-lg object-cover" />
              : <div aria-hidden className="aspect-[2/3] w-full rounded-lg bg-foreground/5" />}
            <UploadField
              locale={locale} productId={productId} purpose="cover" label={t(locale, "catalog.coverUpload")}
              accept="image/png,image/webp,image/jpeg" hint={t(locale, "catalog.coverHint")}
              onUploaded={(key) => setModuleCover({ moduleId: m.id, key })}
            />
          </div>
        </Panel>
        <Panel title={t(locale, "catalog.danger")}>
          <ActionButton
            disabled={busy} className={`${ui.button} text-red-700`}
            onAction={() => {
              if (!confirm(t(locale, "catalog.confirmDeleteModule"))) return;
              return run(() => deleteModule({ moduleId: m.id })).then((res) => {
                if ("ok" in res) router.push(`/admin/produtos/${productId}/conteudo`);
              });
            }}
          >
            {t(locale, "catalog.deleteModule")}
          </ActionButton>
        </Panel>
      </div>
    </div>
  );
}

/** `YYYY-MM-DDTHH:mm` in the browser's timezone, as datetime-local expects. */
function toLocalInput(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
