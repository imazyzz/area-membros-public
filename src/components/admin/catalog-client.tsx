"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ActionButton } from "@/components/buttons";
import { LOCALES, type Locale, type MessageKey, t } from "@/i18n";
import { focusRing } from "@/lib/utils";
import type { Purpose } from "@/server/admin/upload-check";
import { requestUpload } from "@/server/admin/uploads";
import { ui } from "./ui";

type ActionResult = { ok: true; id?: string } | { error: string };

/** Runs an admin action, keeps a status message and refreshes the server data. */
export function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [msg, setMsg] = useState<MessageKey | null>(null);
  async function run(fn: () => Promise<ActionResult>): Promise<ActionResult> {
    setBusy(true);
    const res = await fn().catch((): ActionResult => ({ error: "admin.failed" }));
    setBusy(false);
    setMsg("ok" in res ? "admin.done" : res.error === "invalid_input" ? "admin.invalidInput" : (res.error as MessageKey));
    startRefresh(() => router.refresh());
    return res;
  }
  /** Form `action` wrapper (form actions must resolve to void). */
  const act = (fn: (d: FormData) => Promise<ActionResult>) => async (d: FormData) => { await run(() => fn(d)); };
  return { busy: busy || refreshing, msg, run, act };
}

export function Status({ locale, msg }: { locale: Locale; msg: MessageKey | null }) {
  if (!msg) return null;
  return <p role={msg === "admin.done" ? "status" : "alert"} className={ui.muted}>{t(locale, msg)}</p>;
}

/** Text inputs for every locale, named `${name}.${locale}`; only pt-BR is required (none when `optional` or `multiline`). */
export function LocalizedInputs(p: {
  locale: Locale; name: string; label: string; values?: Record<string, string>; max: number; multiline?: boolean; optional?: boolean;
}) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-sm font-medium">{p.label}</legend>
      {LOCALES.map((l, i) => {
        const props = {
          name: `${p.name}.${l}`, defaultValue: p.values?.[l] ?? "", maxLength: p.max, required: i === 0 && !p.multiline && !p.optional,
          "aria-label": `${p.label} (${l})`, className: `${ui.input} w-full ${p.multiline ? "py-2" : ""}`,
        };
        return (
          <div key={l} className="grid grid-cols-[3.5rem_1fr] items-start gap-2">
            <span className="pt-2.5 font-mono text-xs text-foreground/60">{l}</span>
            {p.multiline ? <textarea rows={3} {...props} /> : <input {...props} />}
          </div>
        );
      })}
    </fieldset>
  );
}

/** Reads `${name}.${locale}` fields back into a locale map. */
export const readLocalized = (data: FormData, name: string) =>
  Object.fromEntries(LOCALES.map((l) => [l, String(data.get(`${name}.${l}`) ?? "")]));

/** requestUpload → PUT straight to R2 with progress. Resolves to the object key, or a message key on failure. */
export async function uploadToR2(
  productId: string,
  purpose: Purpose,
  file: File,
  onProgress: (pct: number) => void,
): Promise<{ key: string } | { error: MessageKey }> {
  const ticket = await requestUpload({ productId, purpose, mime: purpose === "xlsx" && /\.xlsx$/i.test(file.name) && (!file.type || file.type === "application/zip" || file.type === "application/octet-stream")
    ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : file.type, size: file.size }).catch(() => ({ error: "admin.failed" as const }));
  if (!("ok" in ticket)) return { error: ticket.error === "invalid_input" ? "admin.invalidInput" : ticket.error };
  const ok = await new Promise<boolean>((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", ticket.url);
    xhr.setRequestHeader("Content-Type", ticket.mime);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => resolve(false);
    xhr.send(file);
  });
  return ok ? { key: ticket.key } : { error: "upload.failed" };
}

/** File picker that uploads on change and hands the key to `onUploaded` (which saves it with a verifying action). */
export function UploadField(p: {
  locale: Locale; productId: string; purpose: Purpose; label: string; accept: string;
  onUploaded: (key: string) => Promise<ActionResult>; hint?: string;
}) {
  const [pct, setPct] = useState<number | null>(null);
  const [msg, setMsg] = useState<MessageKey | null>(null);
  const router = useRouter();
  return (
    <div className="grid gap-1.5">
      <label className={ui.label}>{p.label}
        <input
          type="file" accept={p.accept} disabled={pct !== null}
          className={`text-sm file:mr-3 file:rounded-lg file:border file:border-foreground/15 file:bg-surface file:px-3 file:py-2 file:text-sm file:font-medium ${focusRing}`}
          onChange={(e) => void (async (input: HTMLInputElement) => {
            const file = input.files?.[0];
            if (!file) return;
            setMsg(null);
            setPct(0);
            const up = await uploadToR2(p.productId, p.purpose, file, setPct);
            const res: ActionResult = "key" in up ? await p.onUploaded(up.key).catch(() => ({ error: "admin.failed" })) : up;
            setPct(null);
            input.value = "";
            setMsg("ok" in res ? "admin.done" : res.error === "invalid_input" ? "admin.invalidInput" : (res.error as MessageKey));
            router.refresh();
          })(e.currentTarget)}
        />
      </label>
      {p.hint && <p className="text-xs text-foreground/60">{p.hint}</p>}
      {pct !== null && <progress max={100} value={pct} aria-label={t(p.locale, "upload.progress")} className="h-2 w-full" />}
      <Status locale={p.locale} msg={msg} />
    </div>
  );
}

/** Up/down buttons; `name` makes each accessible name unique ("Subir: Módulo 1"). */
export function MoveButtons({ locale, name, onMove, first, last }: {
  locale: Locale; name: string; onMove: (dir: "up" | "down") => unknown; first: boolean; last: boolean;
}) {
  const btn = `inline-flex size-9 items-center justify-center rounded-lg border border-foreground/15 hover:bg-foreground/5 disabled:opacity-30 ${focusRing}`;
  return (
    <span className="flex gap-1">
      <ActionButton disabled={first} onAction={() => onMove("up")} aria-label={t(locale, "catalog.moveUp", { name })} className={btn}>↑</ActionButton>
      <ActionButton disabled={last} onAction={() => onMove("down")} aria-label={t(locale, "catalog.moveDown", { name })} className={btn}>↓</ActionButton>
    </span>
  );
}
