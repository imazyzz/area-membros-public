"use client";

import { ActionButton, SubmitButton } from "@/components/buttons";
import { LOCALES, type Locale, pick, t } from "@/i18n";
import { clearItemFile, createItem, deleteItem, moveItem, setItemFile, setItemLink, setItemVideo, updateItem } from "@/server/admin/items";
import { LocalizedInputs, MoveButtons, readLocalized, Status, UploadField, useAction } from "./catalog-client";
import { Panel, ui } from "./ui";

const TYPES = ["audio", "pdf", "video", "link", "xlsx"] as const;
type Item = {
  id: string; type: string; title: Record<string, string>;
  files: { locale: string; r2Key: string | null; videoUrl: string | null; externalUrl: string | null }[];
};

const ACCEPT = { audio: "audio/mpeg,audio/mp4,audio/x-m4a", pdf: "application/pdf", xlsx: ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } as const;

/** Items of one module: create, edit, order, delete, and one file or link per locale. */
export function ItemsEditor({ locale, productId, moduleId, items }: { locale: Locale; productId: string; moduleId: string; items: Item[] }) {
  const { busy, msg, run, act } = useAction();
  const typeLabel = (type: string) => t(locale, `catalog.type.${type}` as "catalog.type.audio");

  return (
    <Panel title={t(locale, "catalog.items")}>
      <div className="grid gap-4">
        <Status locale={locale} msg={msg} />
        {items.length === 0 && <p className={ui.muted}>{t(locale, "catalog.noItems")}</p>}
        <ol className="grid gap-3">
          {items.map((item, i) => {
            const name = pick(locale, item.title) ?? "—";
            return (
              <li key={item.id} className="flex items-start gap-2 rounded-lg border border-foreground/10 pr-2">
                <details className="min-w-0 flex-1">
                  <summary className="flex min-h-13 cursor-pointer items-center gap-3 p-3">
                    <span className="w-6 text-sm text-foreground/60 tabular-nums">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
                    <span className={ui.muted}>{typeLabel(item.type)} · {item.files.length}/{LOCALES.length}</span>
                  </summary>
                  <div className="grid gap-5 border-t border-foreground/10 p-3">
                    <form
                      className="grid gap-3"
                      action={act((d) => updateItem({ itemId: item.id, type: d.get("type"), title: readLocalized(d, "title") }))}
                    >
                      <LocalizedInputs locale={locale} name="title" label={t(locale, "catalog.title")} values={item.title} max={200} />
                      <label className={ui.label}>{t(locale, "catalog.type")}
                        <select name="type" defaultValue={item.type} className={`${ui.input} w-fit`}>
                          {TYPES.map((ty) => <option key={ty} value={ty}>{typeLabel(ty)}</option>)}
                        </select>
                      </label>
                      <SubmitButton disabled={busy} className={ui.primary}>{t(locale, "products.save")}</SubmitButton>
                    </form>
                    <div className="grid gap-4">
                      {LOCALES.map((l) => {
                        const file = item.files.find((f) => f.locale === l);
                        return (
                          <div key={l} className="grid gap-2 rounded-lg bg-foreground/[.03] p-3">
                            <p className="flex flex-wrap items-center gap-2 text-sm">
                              <span className="font-mono text-xs text-foreground/60">{l}</span>
                              <span className="min-w-0 flex-1 truncate">{file ? (file.externalUrl ?? file.videoUrl ?? file.r2Key) : t(locale, "catalog.noFile")}</span>
                              {file && (
                                <ActionButton
                                  disabled={busy} className={ui.button}
                                  onAction={() => run(() => clearItemFile({ itemId: item.id, locale: l }))}
                                >
                                  {t(locale, "catalog.removeFile")}
                                </ActionButton>
                              )}
                            </p>
                            {item.type === "video" || item.type === "link" ? (
                              <form
                                className="flex flex-wrap items-end gap-2"
                                action={act((d) => (item.type === "link" ? setItemLink : setItemVideo)({ itemId: item.id, locale: l, url: String(d.get("url") ?? "") }))}
                              >
                                <label className={`${ui.label} min-w-60 flex-1`}>{t(locale, item.type === "link" ? "catalog.externalUrl" : "catalog.videoUrl", { locale: l })}
                                  <input name="url" type="url" required maxLength={500} defaultValue={file?.externalUrl ?? file?.videoUrl ?? ""} placeholder={item.type === "link" ? "https://…" : "https://youtu.be/…"} className={ui.input} />
                                </label>
                                <SubmitButton disabled={busy} className={ui.button}>{t(locale, "products.save")}</SubmitButton>
                              </form>
                            ) : (
                              <UploadField
                                locale={locale} productId={productId} purpose={item.type as "audio" | "pdf" | "xlsx"}
                                label={t(locale, "catalog.fileUpload", { locale: l })} accept={ACCEPT[item.type as "audio" | "pdf" | "xlsx"]}
                                hint={t(locale, item.type === "audio" ? "catalog.audioHint" : item.type === "xlsx" ? "catalog.xlsxHint" : "catalog.pdfHint")}
                                onUploaded={(key) => setItemFile({ itemId: item.id, locale: l, key })}
                              />
                            )}
                          </div>
                        );
                      })}
                      {(item.type === "video" || item.type === "link") && <p className="text-xs text-foreground/60">{t(locale, item.type === "link" ? "catalog.linkHint" : "catalog.videoHint")}</p>}
                    </div>
                    <ActionButton
                      disabled={busy} className={`${ui.button} text-red-700`}
                      onAction={() => confirm(t(locale, "catalog.confirmDeleteItem")) && run(() => deleteItem({ itemId: item.id }))}
                    >
                      {t(locale, "catalog.deleteItem")}
                    </ActionButton>
                  </div>
                </details>
                <span className="pt-2">
                  <MoveButtons
                    locale={locale} name={name} first={i === 0} last={i === items.length - 1}
                    onMove={(dir) => run(() => moveItem({ itemId: item.id, dir }))}
                  />
                </span>
              </li>
            );
          })}
        </ol>
        <form
          className="flex flex-wrap items-end gap-2 border-t border-foreground/10 pt-4"
          action={act((d) => createItem({ moduleId, type: d.get("type"), title: { "pt-BR": String(d.get("title") ?? "") } }))}
        >
          <label className={`${ui.label} min-w-60 flex-1`}>{t(locale, "catalog.newItem")}
            <input name="title" required maxLength={200} className={ui.input} />
          </label>
          <label className={ui.label}>{t(locale, "catalog.type")}
            <select name="type" className={ui.input}>{TYPES.map((ty) => <option key={ty} value={ty}>{typeLabel(ty)}</option>)}</select>
          </label>
          <SubmitButton disabled={busy} className={ui.button}>{t(locale, "catalog.add")}</SubmitButton>
        </form>
      </div>
    </Panel>
  );
}
