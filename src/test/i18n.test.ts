import { describe, expect, it } from "vitest";
import { isLocale, LOCALES, pick, t } from "@/i18n";
import en from "@/i18n/messages/en";
import es from "@/i18n/messages/es";
import ptBR from "@/i18n/messages/pt-BR";

describe("i18n", () => {
  it("dictionaries share the same keys", () => {
    const keys = Object.keys(ptBR).sort();
    expect(Object.keys(es).sort()).toEqual(keys);
    expect(Object.keys(en).sort()).toEqual(keys);
  });

  it("t interpolates vars and keeps missing ones intact", () => {
    expect(t("pt-BR", "bonus.countdown", { dias: 3 })).toContain("3");
    expect(t("pt-BR", "bonus.countdown")).toContain("{dias}");
  });

  it("pick returns the locale value or null, never a silent fallback", () => {
    expect(pick("pt-BR", { "pt-BR": "Olá" })).toBe("Olá");
    expect(pick("es", { "pt-BR": "Olá" })).toBeNull();
    expect(pick("es", { es: "" })).toBeNull();
  });

  it("isLocale validates input", () => {
    expect(LOCALES[0]).toBe("pt-BR");
    expect(isLocale("es")).toBe(true);
    expect(isLocale("fr")).toBe(false);
    expect(isLocale(null)).toBe(false);
  });
});
