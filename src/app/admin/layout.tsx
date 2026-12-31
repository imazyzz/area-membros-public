import { AdminNav } from "@/components/admin/AdminNav";
import { adminTheme, ui } from "@/components/admin/ui";
import { SignOutButton } from "@/components/SignOutButton";
import { isLocale, LOCALES, t, type MessageKey } from "@/i18n";
import { cn } from "@/lib/utils";
import { requireAdmin } from "@/server/session";

const NAV: { href: string; label: MessageKey }[] = [
  { href: "/admin", label: "admin.nav.overview" },
  { href: "/admin/pessoas", label: "admin.nav.people" },
  { href: "/admin/assinaturas", label: "admin.nav.subscriptions" },
  { href: "/admin/compartilhamento", label: "admin.nav.sharing" },
  { href: "/admin/webhooks", label: "admin.nav.webhooks" },
  { href: "/admin/auditoria", label: "admin.nav.audit" },
  { href: "/admin/produtos", label: "admin.nav.products" },
  { href: "/admin/integracoes", label: "mcp.title" },
];

// Each admin page also calls requireAdmin(): layouts are not re-run on client navigation.
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const { user } = await requireAdmin({ setup: true });
  const locale = isLocale(user.locale) ? user.locale : LOCALES[0];
  return (
    <div lang={locale} style={adminTheme} className="flex flex-1 flex-col bg-background font-sans text-foreground lg:flex-row">
      <aside className="flex flex-col gap-4 border-b border-foreground/10 bg-surface p-3 lg:sticky lg:top-0 lg:h-dvh lg:w-60 lg:shrink-0 lg:border-r lg:border-b-0 lg:p-4">
        <div className="flex items-center justify-between gap-3 lg:contents">
          <p className="px-3 pt-1 text-sm font-semibold">{t(locale, "admin.nav.label")}</p>
          <SignOutButton locale={locale} className={`${ui.button} lg:hidden`} />
        </div>
        <AdminNav label={t(locale, "admin.nav.label")} items={NAV.map((n) => ({ href: n.href, text: t(locale, n.label) }))} />
        <div className="mt-auto hidden gap-3 border-t border-foreground/10 px-3 pt-4 lg:grid">
          <p className="grid text-sm">
            <span className="truncate font-medium">{user.name}</span>
            <span className="truncate text-foreground/60">{user.email}</span>
          </p>
          <SignOutButton locale={locale} className={cn(ui.button, "w-full")} />
        </div>
      </aside>
      <main className="mx-auto grid w-full max-w-6xl flex-1 content-start gap-6 px-4 py-6 lg:px-8 lg:py-8">{children}</main>
    </div>
  );
}
