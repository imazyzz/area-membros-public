"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { SubmitButton } from "@/components/buttons";
import { LOCALES, type Locale, type MessageKey, t } from "@/i18n";
import { createPerson } from "@/server/admin/people";
import { ui } from "./ui";

const field = ui.input;

export function NewPersonForm({ locale, offerables }: { locale: Locale; offerables: { id: string; name: string }[] }) {
  const router = useRouter();
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(data: FormData) {
    setBusy(true);
    setError(null);
    const res = await createPerson({
      email: data.get("email"), name: data.get("name"), locale: data.get("locale"),
      offerableIds: data.getAll("offerableIds"), startedAt: data.get("startedAt") || undefined,
    }).catch((): { error: string } => ({ error: "admin.failed" }));
    setBusy(false);
    if ("ok" in res && res.userId) return router.push(`/admin/pessoas/${res.userId}`);
    const key = "error" in res ? res.error : "admin.failed";
    setError(key === "invalid_input" ? "admin.invalidInput" : (key as MessageKey));
  }

  return (
    <form action={submit} className="grid gap-4">
      <label className={ui.label}>{t(locale, "people.email")}<input name="email" type="email" required className={field} /></label>
      <label className={ui.label}>{t(locale, "people.name")}<input name="name" required className={field} /></label>
      <label className={ui.label}>
        {t(locale, "people.locale")}
        <select name="locale" defaultValue={LOCALES[0]} className={field}>{LOCALES.map((l) => <option key={l}>{l}</option>)}</select>
      </label>
      <fieldset className="grid gap-1">
        <legend className="text-sm font-medium">{t(locale, "people.offerables")}</legend>
        {offerables.map((o) => (
          <label key={o.id} className={ui.check}><input type="checkbox" name="offerableIds" value={o.id} />{o.name}</label>
        ))}
      </fieldset>
      <label className={ui.label}>{t(locale, "people.originalDate")}<input name="startedAt" type="date" className={field} /></label>
      <p className={ui.muted}>{t(locale, "people.newHint")}</p>
      {error && <p role="alert" className="text-sm text-red-700">{t(locale, error)}</p>}
      <SubmitButton disabled={busy} className={ui.primary}>{t(locale, "people.create")}</SubmitButton>
    </form>
  );
}
