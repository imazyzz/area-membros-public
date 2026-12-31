"use client";

import { useState } from "react";
import { ActionButton, SubmitButton } from "@/components/buttons";
import { LOCALES, type Locale, t } from "@/i18n";
import {
  createOfferable, deleteOfferable, type FetchedOffer, fetchCaktoOffers, linkGatewayOffer, unlinkGatewayOffer,
} from "@/server/admin/offers";
import { Status, useAction } from "./catalog-client";
import { Badge, Panel, Table, ui } from "./ui";

const KINDS = ["main", "orderbump", "upsell", "downsell", "subscription"] as const;

type Offerable = {
  id: string; name: string; kind: string; dependsOnOfferableId: string | null; grantsMonthly: boolean;
  offers: { externalOfferId: string; locale: string; checkoutUrl: string }[];
};

/** A product's sellable items and the Cakto offers linked to each (picked from the Cakto API or typed). */
export function OffersEditor({ locale, productId, offerables }: { locale: Locale; productId: string; offerables: Offerable[] }) {
  const { busy, msg, run, act } = useAction();
  const [fetched, setFetched] = useState<FetchedOffer[] | null>(null);
  const kind = (k: string) => t(locale, `offers.kind.${k as (typeof KINDS)[number]}`);
  const nameOf = (id: string | null) => offerables.find((o) => o.id === id)?.name;

  async function fetchOffers() {
    const res = await run(async () => {
      const r = await fetchCaktoOffers({});
      if ("offers" in r) setFetched(r.offers);
      return "offers" in r ? { ok: true } : r;
    });
    return res;
  }

  return (
    <div className="grid gap-6">
      <p className={ui.muted}>{t(locale, "offers.intro")}</p>
      <div className="flex flex-wrap items-center gap-3">
        <ActionButton disabled={busy} className={ui.button} onAction={fetchOffers}>{t(locale, "offers.fetch")}</ActionButton>
        <Status locale={locale} msg={msg} />
      </div>
      {offerables.length === 0 && <p className={ui.muted}>{t(locale, "offers.empty")}</p>}
      {offerables.map((o) => (
        <Panel
          key={o.id}
          title={<span className="flex flex-wrap items-center gap-2">{o.name}<Badge>{kind(o.kind)}</Badge></span>}
          actions={
            <ActionButton disabled={busy} className={ui.button} onAction={() => confirm(t(locale, "offers.confirmDelete", { name: o.name })) && run(() => deleteOfferable({ offerableId: o.id }))}>
              {t(locale, "offers.delete")}
            </ActionButton>
          }
        >
          <div className="grid gap-4">
            {(o.dependsOnOfferableId || o.grantsMonthly) && (
              <p className={ui.muted}>
                {[o.dependsOnOfferableId && `${t(locale, "offers.dependsOn")}: ${nameOf(o.dependsOnOfferableId) ?? "—"}`, o.grantsMonthly && t(locale, "offers.grantsMonthly")]
                  .filter(Boolean).join(" · ")}
              </p>
            )}
            {o.offers.length ? (
              <div className="rounded-lg border border-foreground/10">
                <Table heads={[t(locale, "offers.offerId"), t(locale, "offers.locale"), t(locale, "offers.checkout"), ""]}>
                  {o.offers.map((g) => (
                    <tr key={g.externalOfferId}>
                      <td className={`${ui.td} font-mono text-xs`}>{g.externalOfferId}</td>
                      <td className={ui.td}>{g.locale}</td>
                      <td className={`${ui.td} break-all`}><a href={g.checkoutUrl} target="_blank" rel="noopener noreferrer" className={ui.link}>{g.checkoutUrl}</a></td>
                      <td className={`${ui.td} text-right`}>
                        <ActionButton disabled={busy} className={ui.button} onAction={() => run(() => unlinkGatewayOffer({ externalOfferId: g.externalOfferId }))}>
                          {t(locale, "offers.unlink")}
                        </ActionButton>
                      </td>
                    </tr>
                  ))}
                </Table>
              </div>
            ) : <p role="note" className="text-sm text-amber-800">{t(locale, "offers.noLinks")}</p>}
            <LinkForm locale={locale} offerableId={o.id} fetched={fetched} busy={busy} onSubmit={(d) => run(() => linkGatewayOffer(d))} />
          </div>
        </Panel>
      ))}
      <Panel title={t(locale, "offers.new")}>
        <form
          className="grid gap-4 sm:grid-cols-2"
          action={act((d) => createOfferable({
            productId, name: String(d.get("name") ?? ""), kind: d.get("kind"),
            dependsOnOfferableId: d.get("dependsOn") || null, grantsMonthly: d.get("grantsMonthly") === "on",
          }))}
        >
          <label className={ui.label}>{t(locale, "offers.name")}
            <input name="name" required maxLength={100} className={ui.input} />
          </label>
          <label className={ui.label}>{t(locale, "offers.kind")}
            <select name="kind" defaultValue="main" className={ui.input}>
              {KINDS.map((k) => <option key={k} value={k}>{kind(k)}</option>)}
            </select>
          </label>
          <label className={ui.label}>{t(locale, "offers.dependsOn")}
            <select name="dependsOn" defaultValue="" className={ui.input}>
              <option value="">{t(locale, "offers.dependsOnNone")}</option>
              {offerables.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            <span className="text-xs font-normal text-foreground/60">{t(locale, "offers.dependsOnHint")}</span>
          </label>
          <label className={ui.check}><input type="checkbox" name="grantsMonthly" />{t(locale, "offers.grantsMonthly")}</label>
          <SubmitButton disabled={busy} className={ui.primary}>{t(locale, "offers.create")}</SubmitButton>
        </form>
      </Panel>
    </div>
  );
}

type LinkInput = { offerableId: string; externalOfferId: string; locale: string; checkoutUrl: string };

/** Picking a fetched Cakto offer fills the id and a checkout link; both stay editable. */
function LinkForm(p: { locale: Locale; offerableId: string; fetched: FetchedOffer[] | null; busy: boolean; onSubmit: (d: LinkInput) => Promise<unknown> }) {
  const { locale } = p;
  const [offerId, setOfferId] = useState("");
  const [checkout, setCheckout] = useState("");
  const money = (o: FetchedOffer) => new Intl.NumberFormat(locale, { style: "currency", currency: o.currency }).format(o.price);
  return (
    <form
      className="grid gap-3 rounded-lg bg-foreground/[0.02] p-3"
      action={async (d) => {
        await p.onSubmit({ offerableId: p.offerableId, externalOfferId: offerId, locale: String(d.get("locale") ?? ""), checkoutUrl: checkout });
        setOfferId("");
        setCheckout("");
      }}
    >
      {p.fetched && (
        <label className={ui.label}>{t(locale, "offers.pick")}
          <select
            className={ui.input} value="" aria-describedby={`hint-${p.offerableId}`}
            onChange={(e) => {
              setOfferId(e.target.value);
              setCheckout(`https://pay.cakto.com.br/${e.target.value}`);
            }}
          >
            <option value="">{t(locale, "offers.pickPlaceholder")}</option>
            {p.fetched.map((o) => (
              <option key={o.id} value={o.id} disabled={Boolean(o.linkedTo)}>
                {`${o.productName} · ${o.name} · ${money(o)}${o.linkedTo ? ` (${t(locale, "offers.linkedTo", { name: o.linkedTo })})` : ""}`}
              </option>
            ))}
          </select>
          <span id={`hint-${p.offerableId}`} className="text-xs font-normal text-foreground/60">{t(locale, "offers.manualHint")}</span>
        </label>
      )}
      <div className="grid gap-3 sm:grid-cols-[10rem_8rem_1fr]">
        <label className={ui.label}>{t(locale, "offers.offerId")}
          <input required maxLength={100} pattern="[A-Za-z0-9_\-]+" value={offerId} onChange={(e) => setOfferId(e.target.value)} className={`${ui.input} font-mono`} />
        </label>
        <label className={ui.label}>{t(locale, "offers.locale")}
          <select name="locale" defaultValue={LOCALES[0]} className={ui.input}>
            {LOCALES.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </label>
        <label className={ui.label}>{t(locale, "offers.checkout")}
          <input type="url" required maxLength={500} placeholder="https://pay.cakto.com.br/…" value={checkout} onChange={(e) => setCheckout(e.target.value)} className={ui.input} />
          <span className="text-xs font-normal text-foreground/60">{t(locale, "offers.checkoutHint")}</span>
        </label>
      </div>
      <SubmitButton disabled={p.busy} className={ui.primary}>{t(locale, "offers.link")}</SubmitButton>
    </form>
  );
}
