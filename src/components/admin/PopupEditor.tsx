"use client";

import { ActionButton, SubmitButton } from "@/components/buttons";
import { type Locale, t } from "@/i18n";
import { savePopup, setPopupImage } from "@/server/admin/popup";
import { LocalizedInputs, readLocalized, Status, UploadField, useAction } from "./catalog-client";
import { Panel, ui } from "./ui";

type Popup = {
  active: boolean; title: Record<string, string>; body: Record<string, string>; ctaLabel: Record<string, string>;
  href: string | null; imageUrl: string | null;
};

/** The product's single pop-up: text, optional button and image, on/off. */
export function PopupEditor({ locale, productId, popup }: { locale: Locale; productId: string; popup: Popup | null }) {
  const { busy, msg, run, act } = useAction();
  return (
    <div className="grid gap-6">
      <p className={ui.muted}>{t(locale, "popup.intro")}</p>
      <Panel>
        <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
          <form
            className="grid content-start gap-3"
            action={act((d) => savePopup({
              productId, active: d.get("active") === "on", title: readLocalized(d, "title"), body: readLocalized(d, "body"),
              ctaLabel: readLocalized(d, "ctaLabel"), href: String(d.get("href") ?? ""),
            }))}
          >
            <label className={ui.check}><input type="checkbox" name="active" defaultChecked={popup?.active ?? true} />{t(locale, "popup.active")}</label>
            <LocalizedInputs locale={locale} name="title" label={t(locale, "popup.title")} values={popup?.title} max={120} />
            <LocalizedInputs locale={locale} name="body" label={t(locale, "popup.body")} values={popup?.body} max={1000} multiline />
            <LocalizedInputs locale={locale} name="ctaLabel" label={t(locale, "popup.ctaLabel")} values={popup?.ctaLabel} max={40} optional />
            <label className={ui.label}>{t(locale, "popup.href")}
              <input name="href" type="url" maxLength={500} defaultValue={popup?.href ?? ""} placeholder="https://" className={ui.input} />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <SubmitButton disabled={busy} className={ui.primary}>{t(locale, "products.save")}</SubmitButton>
              <Status locale={locale} msg={msg} />
            </div>
          </form>
          <div className="grid content-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- signed R2 preview. */}
            {popup?.imageUrl && <img src={popup.imageUrl} alt="" className="aspect-video w-full rounded-lg object-cover" />}
            {popup ? (
              <UploadField
                locale={locale} productId={productId} purpose="popup" label={t(locale, "popup.image")}
                accept="image/png,image/webp,image/jpeg" hint={t(locale, "popup.imageHint")}
                onUploaded={(key) => setPopupImage({ productId, imageKey: key })}
              />
            ) : <p className={ui.muted}>{t(locale, "popup.saveFirst")}</p>}
            {popup?.imageUrl && (
              <ActionButton disabled={busy} className={ui.button} onAction={() => run(() => setPopupImage({ productId, imageKey: null }))}>
                {t(locale, "popup.removeImage")}
              </ActionButton>
            )}
          </div>
        </div>
      </Panel>
    </div>
  );
}
