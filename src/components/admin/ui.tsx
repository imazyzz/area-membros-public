import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { cn, focusRing } from "@/lib/utils";

/** Neutral palette for every admin screen: the admin never takes a product's theme. */
export const adminTheme = { "--accent": "#18181b", "--bg": "#fafafa", "--surface": "#ffffff", "--fg": "#18181b" } as CSSProperties;

export const ui = {
  card: "rounded-xl border border-foreground/10 bg-surface shadow-xs",
  input: `min-h-10 rounded-lg border border-foreground/15 bg-surface px-3 text-sm ${focusRing}`,
  button: `inline-flex min-h-10 w-fit items-center justify-center gap-2 rounded-lg border border-foreground/15 bg-surface px-4 text-sm font-medium hover:bg-foreground/5 disabled:opacity-50 ${focusRing}`,
  primary: `inline-flex min-h-10 w-fit items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-medium text-background hover:bg-accent/85 disabled:opacity-50 ${focusRing}`,
  link: `font-medium underline-offset-4 hover:underline ${focusRing}`,
  label: "grid gap-1.5 text-sm font-medium",
  check: "flex min-h-10 items-center gap-2 text-sm",
  muted: "text-sm text-foreground/60",
  td: "border-t border-foreground/10 px-4 py-3 align-top",
};

export function PageHeader({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

/** Card with an optional title row; `flush` drops the padding for tables. */
export function Panel(p: { title?: ReactNode; actions?: ReactNode; flush?: boolean; className?: string; children: ReactNode }) {
  return (
    <section className={cn(ui.card, p.className)}>
      {p.title && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4 pb-3">
          <h2 className="text-base font-semibold">{p.title}</h2>
          {p.actions}
        </div>
      )}
      <div className={p.flush ? undefined : cn("px-4 pb-4", !p.title && "pt-4")}>{p.children}</div>
    </section>
  );
}

export function Stat({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className={cn(ui.card, "grid gap-2 p-4")}>
      <span className={ui.muted}>{label}</span>
      <strong className="text-3xl font-semibold tracking-tight tabular-nums">{children}</strong>
    </div>
  );
}

export function Table({ heads, children }: { heads: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr>
            {heads.map((h, i) => (
              <th key={i} scope="col" className="px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-foreground/60">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-4 py-10 text-center text-sm text-foreground/60">{children}</p>;
}

const TONES = {
  neutral: "bg-foreground/5 text-foreground/80 ring-foreground/10",
  success: "bg-emerald-50 text-emerald-800 ring-emerald-600/20",
  warning: "bg-amber-50 text-amber-800 ring-amber-600/20",
  danger: "bg-red-50 text-red-800 ring-red-600/20",
};
const STATUS_TONE: Record<string, keyof typeof TONES> = {
  ok: "success", active: "success", received: "warning", past_due: "warning",
  error: "danger", refunded: "danger", revoked: "danger",
};

/** Pill for a status value; tone comes from the raw status, the text from the caller. */
export function Badge({ status, tone, children }: { status?: string; tone?: keyof typeof TONES; children: ReactNode }) {
  const t = tone ?? STATUS_TONE[status ?? ""] ?? "neutral";
  return <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${TONES[t]}`}>{children}</span>;
}

/** Previous/next links; `label` names the nav landmark. */
export function Pager(p: { label: string; prev?: string; next?: string; prevText: string; nextText: string; children?: ReactNode }) {
  if (!p.prev && !p.next && !p.children) return null;
  return (
    <nav aria-label={p.label} className="flex items-center justify-between gap-3">
      <span className={ui.muted}>{p.children}</span>
      <div className="flex gap-2">
        {p.prev && <Link href={p.prev} className={ui.button}>{p.prevText}</Link>}
        {p.next && <Link href={p.next} className={ui.button}>{p.nextText}</Link>}
      </div>
    </nav>
  );
}
