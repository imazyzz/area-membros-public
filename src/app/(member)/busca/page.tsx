import Form from "next/form";
import Link from "next/link";
import { SubmitButton } from "@/components/buttons";
import { ModulePoster, posterGrid } from "@/components/member/ModulePoster";
import { t } from "@/i18n";
import { focusRing } from "@/lib/utils";
import { getMemberCatalog } from "@/server/access";
import { searchCatalog, withCovers } from "@/server/catalog-home";
import { requireMember } from "@/server/session";

export default async function SearchPage({ searchParams }: PageProps<"/busca">) {
  const { user, product, locale } = await requireMember();
  const raw = (await searchParams).q;
  const q = (typeof raw === "string" ? raw : "").slice(0, 100);
  const found = q.trim() ? searchCatalog(await getMemberCatalog(user.id, product.id, locale), q) : null;
  const modules = found ? await withCovers(found.modules) : [];
  const now = new Date();
  return (
    <div className="grid gap-6">
      <h1 className="font-heading text-2xl md:text-3xl">{t(locale, "search.title")}</h1>
      <Form role="search" action="/busca" className="flex gap-2">
        <label className="flex-1">
          <span className="sr-only">{t(locale, "search.label")}</span>
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder={t(locale, "search.placeholder")}
            className={`h-12 w-full rounded-xl border border-foreground/10 bg-surface px-4 placeholder:text-foreground/50 ${focusRing}`}
          />
        </label>
        <SubmitButton className={`inline-flex h-12 items-center rounded-xl bg-accent px-5 font-semibold text-background ${focusRing}`}>
          {t(locale, "search.submit")}
        </SubmitButton>
      </Form>
      {found && (
        <p role="status" className="text-sm text-foreground/70">
          {t(locale, "search.count", { n: found.modules.length + found.items.length, q })}
        </p>
      )}
      {modules.length > 0 && (
        <ul className={posterGrid}>
          {modules.map((m) => <li key={m.id}><ModulePoster locale={locale} module={m} now={now} /></li>)}
        </ul>
      )}
      {found && found.items.length > 0 && (
        <section className="grid gap-2">
          <h2 className="font-heading text-xl">{t(locale, "search.items")}</h2>
          <ul className="grid gap-1.5">
            {found.items.map((i) => (
              <li key={i.id}>
                <Link
                  href={i.module.kind === "trail" ? "/trilha" : `/modulo/${i.module.id}`}
                  className={`flex min-h-13 flex-col justify-center rounded-2xl border border-foreground/10 bg-surface px-4 py-2 ${focusRing}`}
                >
                  <span>{i.title}</span>
                  <span className="text-sm text-foreground/60">{i.module.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
