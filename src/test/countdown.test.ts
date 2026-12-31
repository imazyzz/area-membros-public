import { describe, expect, it } from "vitest";
import { dripCountdown } from "@/lib/countdown";

const NOW = new Date("2026-11-04T12:00:00Z");
const at = (ms: number) => new Date(NOW.getTime() + ms);
const DAY = 86_400_000;

describe("dripCountdown", () => {
  it("rounds partial days up", () => {
    expect(dripCountdown("pt-BR", at(3 * DAY), NOW).days).toBe(3);
    expect(dripCountdown("pt-BR", at(2 * DAY + 1), NOW).days).toBe(3);
    expect(dripCountdown("pt-BR", at(1), NOW).days).toBe(1);
  });

  it("uses the singular for one day and the plural otherwise", () => {
    expect(dripCountdown("pt-BR", at(DAY), NOW).text).toBe("Libera em 1 dia");
    expect(dripCountdown("pt-BR", at(5 * DAY), NOW).text).toBe("Libera em 5 dias");
  });

  it("never goes below one day while still in drip", () => {
    expect(dripCountdown("pt-BR", at(-DAY), NOW).days).toBe(1);
  });
});
