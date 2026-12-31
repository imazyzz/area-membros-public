"use client";

import { useState } from "react";
import { ActionButton, SubmitButton } from "@/components/buttons";
import { type Locale, type MessageKey, t } from "@/i18n";
import { createBanner, deleteBanner, moveBanner, updateBanner } from "@/server/admin/banners";
import { LocalizedInputs, MoveButtons, readLocalized, Status, uploadToR2, UploadField, useAction } from "./catalog-client";
import { Panel, ui } from "./ui";

type Banner = {
  id: string; href: string | null; alt: Record<string, string>; active: boolean;
  imageUrl: string | null; mobileImageUrl: string | null;
};

const ACCEPT = "image/png,image/webp,image/jpeg";

/** Banner list (preview, link, alt text, visibility, order, images) and the new-banner form. */
export function BannersEditor({ locale, productId, banners }: { locale: Locale; productId: string; banners: Banner[] }) {
  const { busy, msg, run, act } = useAction();
  return (
    <div className="grid gap-6">
      <Status locale={locale} msg={msg} />
      {banners.length === 0 && <p className={ui.muted}>{t(locale, "banners.empty")}</p>}
      {banners.map((b, i) => (
        <Panel
          key={b.id}
          title={t(locale, "banners.item", { n: i + 1 })}
          actions={(
            <MoveButtons
              locale={locale} name={t(locale, "banners.item", { n: i + 1 })} first={i === 0} last={i === banners.length - 1}
              onMove={(dir) => run(() => moveBanner({ bannerId: b.id, dir }))}
            />
          )}
        >
          <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
            <form
              className="grid content-start gap-3"
              action={act((d) => updateBanner({
                bannerId: b.id, href: String(d.get("href") ?? ""), alt: readLocalized(d, "alt"), active: d.get("active") === "on",
              }))}
            >
              <label className={ui.label}>{t(locale, "banners.href")}
                <input name="href" type="url" maxLength={500} defaultValue={b.href ?? ""} placeholder="https://" className={ui.input} />
              </label>
              <LocalizedInputs locale={locale} name="alt" label={t(locale, "banners.alt")} values={b.alt} max={200} />
              <label className={ui.check}><input type="checkbox" name="active" defaultChecked={b.active} />{t(locale, "banners.active")}</label>
              <div className="flex flex-wrap gap-2">
                <SubmitButton disabled={busy} className={ui.primary}>{t(locale, "products.save")}</SubmitButton>
                <ActionButton
                  disabled={busy} className={`${ui.button} text-red-700`}
                  onAction={() => confirm(t(locale, "banners.confirmDelete")) && run(() => deleteBanner({ bannerId: b.id }))}
                >
                  {t(locale, "catalog.delete")}
                </ActionButton>
              </div>
            </form>
            <div className="grid content-start gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- signed R2 preview. */}
              {b.imageUrl && <img src={b.imageUrl} alt="" className="aspect-[39/10] w-full rounded-lg object-cover" />}
              <UploadField
                locale={locale} productId={productId} purpose="banner" label={t(locale, "banners.desktop")} accept={ACCEPT}
                hint={t(locale, "banners.desktopHint")}
                onUploaded={(key) => updateBanner({ bannerId: b.id, href: b.href ?? "", alt: b.alt, active: b.active, imageKey: key })}
              />
              {/* eslint-disable-next-line @next/next/no-img-element -- signed R2 preview. */}
              {b.mobileImageUrl && <img src={b.mobileImageUrl} alt="" className="aspect-[4/5] w-32 rounded-lg object-cover" />}
              <UploadField
                locale={locale} productId={productId} purpose="banner" label={t(locale, "banners.mobile")} accept={ACCEPT}
                hint={t(locale, "banners.mobileHint")}
                onUploaded={(key) => updateBanner({ bannerId: b.id, href: b.href ?? "", alt: b.alt, active: b.active, mobileImageKey: key })}
              />
              {b.mobileImageUrl && (
                <ActionButton
                  disabled={busy} className={ui.button}
                  onAction={() => run(() => updateBanner({ bannerId: b.id, href: b.href ?? "", alt: b.alt, active: b.active, mobileImageKey: null }))}
                >
                  {t(locale, "banners.removeMobile")}
                </ActionButton>
              )}
            </div>
          </div>
        </Panel>
      ))}
      <NewBanner locale={locale} productId={productId} />
    </div>
  );
}

/** Uploads the desktop (and optional mobile) image first, then creates the banner with the verified keys. */
function NewBanner({ locale, productId }: { locale: Locale; productId: string }) {
  const { busy, msg, run } = useAction();
  const [pct, setPct] = useState<number | null>(null);
  const [err, setErr] = useState<MessageKey | null>(null);

  async function submit(d: FormData) {
    setErr(null);
    const desktop = d.get("image");
    const mobile = d.get("mobileImage");
    if (!(desktop instanceof File) || desktop.size === 0) return;
    setPct(0);
    const up = await uploadToR2(productId, "banner", desktop, setPct);
    const upMobile = mobile instanceof File && mobile.size > 0 ? await uploadToR2(productId, "banner", mobile, setPct) : null;
    setPct(null);
    if ("error" in up) return setErr(up.error);
    if (upMobile && "error" in upMobile) return setErr(upMobile.error);
    await run(() => createBanner({
      productId, imageKey: up.key, mobileImageKey: upMobile?.key ?? null, href: String(d.get("href") ?? ""), alt: readLocalized(d, "alt"),
    }));
  }

  return (
    <Panel title={t(locale, "banners.new")}>
      <form action={submit} className="grid gap-3">
        <label className={ui.label}>{t(locale, "banners.desktop")}
          <input type="file" name="image" required accept={ACCEPT} className="text-sm" />
          <span className="text-xs font-normal text-foreground/60">{t(locale, "banners.desktopHint")}</span>
        </label>
        <label className={ui.label}>{t(locale, "banners.mobile")}
          <input type="file" name="mobileImage" accept={ACCEPT} className="text-sm" />
          <span className="text-xs font-normal text-foreground/60">{t(locale, "banners.mobileHint")}</span>
        </label>
        <label className={ui.label}>{t(locale, "banners.href")}
          <input name="href" type="url" maxLength={500} placeholder="https://" className={ui.input} />
        </label>
        <LocalizedInputs locale={locale} name="alt" label={t(locale, "banners.alt")} max={200} />
        {pct !== null && <progress max={100} value={pct} aria-label={t(locale, "upload.progress")} className="h-2 w-full" />}
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton disabled={busy || pct !== null} className={ui.primary}>{t(locale, "catalog.add")}</SubmitButton>
          <Status locale={locale} msg={err ?? msg} />
        </div>
      </form>
    </Panel>
  );
}
