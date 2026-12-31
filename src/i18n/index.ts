import type { Localized } from "@/db/schema/catalog";
import en from "./messages/en";
import es from "./messages/es";
import ptBR, { type MessageKey } from "./messages/pt-BR";

export const LOCALES = ["pt-BR", "es", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export type { MessageKey };

const dictionaries: Record<Locale, Record<MessageKey, string>> = { "pt-BR": ptBR, es, en };

export function isLocale(value: unknown): value is Locale {
  return LOCALES.includes(value as Locale);
}

/** Replaces `{name}`; a var that was not passed stays as `{name}`. */
export function t(locale: Locale, key: MessageKey, vars?: Record<string, string | number>): string {
  return dictionaries[locale][key].replace(/\{(\w+)\}/g, (m, name: string) =>
    vars && name in vars ? String(vars[name]) : m,
  );
}

/** Catalog jsonb field in the member's locale; null when missing (no fallback to another locale). */
export function pick(locale: Locale, field: Localized): string | null {
  return field[locale] || null;
}
