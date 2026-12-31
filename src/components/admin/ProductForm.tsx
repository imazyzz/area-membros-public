"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { SubmitButton } from "@/components/buttons";
import { type Locale, type MessageKey, t } from "@/i18n";
import { focusRing } from "@/lib/utils";
import { type ProductField, type ProductResult, updateProduct, uploadBrandAsset } from "@/server/admin/products";
import { HEADING_FONTS } from "@/theme/tokens";
import { Panel, ui } from "./ui";

const field = ui.input;
const MAX_FILE = 1_000_000;
const COLORS = ["accent", "background", "surface", "text"] as const;
type Color = (typeof COLORS)[number];
type Errors = Partial<Record<ProductField, MessageKey>>;

type Props = {
  locale: Locale;
  product: { id: string; name: string; hosts: string[]; emailFrom: string; replyTo: string; headingFont: string } & Record<Color, string>;
};

/** Normalizes an action result into a status message and per-field errors. */
function read(res: ProductResult | { error: string }): { msg: MessageKey; fields: Errors } {
  if ("ok" in res) return { msg: "admin.done", fields: {} };
  const msg = res.error === "invalid_input" ? "admin.invalidInput" : (res.error as MessageKey);
  return { msg, fields: "fields" in res ? (res.fields ?? {}) : {} };
}

function FieldError({ id, error, locale }: { id: string; error?: MessageKey; locale: Locale }) {
  return error ? <p id={id} role="alert" className="text-sm text-red-700">{t(locale, error)}</p> : null;
}

export function ProductForm({ locale, product }: Props) {
  const router = useRouter();
  const [colors, setColors] = useState<Record<Color, string>>({
    accent: product.accent, background: product.background, surface: product.surface, text: product.text,
  });
  const [fields, setFields] = useState<Errors>({});
  const [msg, setMsg] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const described = (f: ProductField) => (fields[f] ? { "aria-invalid": true, "aria-describedby": `err-${f}` } : {});

  async function submit(data: FormData) {
    setBusy(true);
    const res = await updateProduct({
      productId: product.id, name: data.get("name"), emailFrom: data.get("emailFrom"), replyTo: data.get("replyTo"), headingFont: data.get("headingFont"),
      hosts: String(data.get("hosts") ?? "").split("\n").map((h) => h.trim()).filter(Boolean), ...colors,
    }).catch((): { error: string } => ({ error: "admin.failed" }));
    setBusy(false);
    const r = read(res);
    setMsg(r.msg);
    setFields(r.fields);
    router.refresh();
  }

  return (
    <form action={submit} className="grid gap-6 lg:grid-cols-2">
      <Panel title={t(locale, "products.details")}>
        <div className="grid gap-4">
          <label className={ui.label}>{t(locale, "products.name")}
            <input name="name" required maxLength={100} defaultValue={product.name} className={field} />
          </label>
          <label className={ui.label}>{t(locale, "products.hosts")}
            <textarea name="hosts" rows={4} defaultValue={product.hosts.join("\n")} className={`${field} py-2 font-mono`} {...described("hosts")} />
          </label>
          <FieldError id="err-hosts" error={fields.hosts} locale={locale} />
          <label className={ui.label}>{t(locale, "products.emailFrom")}
            <input name="emailFrom" maxLength={200} defaultValue={product.emailFrom} placeholder="Nome <ola@dominio.com>" className={field} {...described("emailFrom")} />
          </label>
          <FieldError id="err-emailFrom" error={fields.emailFrom} locale={locale} />
          <label className={ui.label}>{t(locale, "products.replyTo")}
            <input name="replyTo" type="email" maxLength={200} defaultValue={product.replyTo} placeholder="suporte@dominio.com" className={field} {...described("replyTo")} />
            <span className="text-xs font-normal text-foreground/60">{t(locale, "products.replyToHint")}</span>
          </label>
          <FieldError id="err-replyTo" error={fields.replyTo} locale={locale} />
        </div>
      </Panel>
      <Panel title={t(locale, "products.colors")}>
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="sr-only">{t(locale, "products.colors")}</legend>
          {COLORS.map((c) => {
            const label = t(locale, `products.${c}`);
            const set = (v: string) => setColors((prev) => ({ ...prev, [c]: v }));
            return (
              <div key={c} className="grid gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 text-sm font-medium">
                    <input type="color" value={colors[c]} onChange={(e) => set(e.target.value)} className={`h-10 w-10 cursor-pointer rounded-lg border border-foreground/15 bg-surface p-1 ${focusRing}`} {...described(c)} />
                    {label}
                  </label>
                  <input
                    aria-label={t(locale, "products.hex", { color: label })} value={colors[c]} onChange={(e) => set(e.target.value)}
                    pattern="#[0-9a-fA-F]{6}" required className={`${field} w-28 font-mono`} {...described(c)}
                  />
                </div>
                <FieldError id={`err-${c}`} error={fields[c]} locale={locale} />
              </div>
            );
          })}
          <label className={`${ui.label} sm:col-span-2`}>{t(locale, "products.headingFont")}
            <select name="headingFont" defaultValue={product.headingFont} className={field}>
              {HEADING_FONTS.map((f) => <option key={f}>{f}</option>)}
            </select>
          </label>
        </fieldset>
        <section aria-label={t(locale, "products.preview")} className="mt-4 grid gap-3 rounded-xl border border-foreground/10 p-4" style={{ background: colors.background, color: colors.text }}>
          <p className="text-sm">{t(locale, "products.preview")}</p>
          <div className="grid gap-2 rounded-xl p-4" style={{ background: colors.surface }}>
            <p>{t(locale, "products.previewText")}</p>
            <span className="w-fit rounded-xl px-4 py-2" style={{ background: colors.accent, color: colors.background }}>{t(locale, "products.previewButton")}</span>
          </div>
        </section>
      </Panel>
      <div className="flex flex-wrap items-center gap-3 lg:col-span-2">
        <SubmitButton disabled={busy} className={ui.primary}>{t(locale, "products.save")}</SubmitButton>
        {msg && <p role={msg === "admin.done" ? "status" : "alert"} className={ui.muted}>{t(locale, msg)}</p>}
      </div>
    </form>
  );
}

export function BrandUpload(p: { locale: Locale; productId: string; kind: "logo" | "favicon"; current: string; slug: string }) {
  const { locale, kind } = p;
  const router = useRouter();
  const [msg, setMsg] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const errId = `err-${kind}`;

  async function submit(data: FormData) {
    const file = data.get("file");
    // Checked here too: Next rejects bodies over 1 MB before the action can return its own message.
    if (file instanceof File && file.size > MAX_FILE) return setMsg("product.fileTooLarge");
    setBusy(true);
    data.set("productId", p.productId);
    data.set("kind", kind);
    const res = await uploadBrandAsset(data).catch((): { error: string } => ({ error: "admin.failed" }));
    setBusy(false);
    setMsg(read(res).msg);
    router.refresh();
  }

  const failed = msg && msg !== "admin.done";
  return (
    <form action={submit} className="grid content-start gap-3">
      <label className={ui.label}>{t(locale, kind === "logo" ? "products.logo" : "products.favicon")}
        <input
          type="file" name="file" required accept={kind === "logo" ? "image/png,image/webp" : "image/png,image/webp,image/x-icon"}
          className={`text-sm file:mr-3 file:rounded-lg file:border file:border-foreground/15 file:bg-surface file:px-3 file:py-2 file:text-sm file:font-medium ${focusRing}`} aria-invalid={failed || undefined} aria-describedby={failed ? errId : undefined}
        />
      </label>
      <p className={`flex items-center gap-3 ${ui.muted}`}>
        {t(locale, "products.current")}:
        {/* eslint-disable-next-line @next/next/no-img-element -- brand route redirects to a signed R2 URL */}
        <img src={`/api/brand/${p.slug}/${kind}?v=${encodeURIComponent(p.current)}`} alt="" className="h-10 w-auto rounded-md border border-foreground/10 bg-surface p-1" />
      </p>
      {msg && <p id={errId} role={failed ? "alert" : "status"} className={ui.muted}>{t(locale, msg)}</p>}
      <SubmitButton disabled={busy} className={ui.button}>{t(locale, "products.upload")}</SubmitButton>
    </form>
  );
}
