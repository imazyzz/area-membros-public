import { describe, expect, it } from "vitest";
import { flagSharing, SHARING_RULES, type SharingLog } from "@/server/admin/sharing";

const now = new Date("2026-11-04T12:00:00Z");
const HOUR = 3600_000;
const log = (o: Partial<SharingLog> & { hoursAgo?: number }): SharingLog => ({
  userId: "u1", ip: "1.1.1.1", country: "BR", userAgent: "UA-0", createdAt: new Date(now.getTime() - (o.hoursAgo ?? 1) * HOUR), ...o,
});

describe("flagSharing", () => {
  it("flags 4 user agents in 72h as devices", () => {
    const logs = [0, 1, 2, 3].map((i) => log({ userAgent: `UA-${i}` }));
    expect(flagSharing(logs, SHARING_RULES, now)).toEqual([{ userId: "u1", devices: 4, ips: 1, countries: 1, reasons: ["devices"] }]);
  });
  it("flags BR + PT as countries", () => {
    const r = flagSharing([log({ country: "BR" }), log({ country: "PT" })], SHARING_RULES, now);
    expect(r[0]?.reasons).toEqual(["countries"]);
  });
  it("ignores the same 4 UAs spread over 10 days", () => {
    const logs = [0, 1, 2, 3].map((i) => log({ userAgent: `UA-${i}`, hoursAgo: 1 + i * 60 }));
    expect(flagSharing(logs, SHARING_RULES, now)).toEqual([]);
  });
  it("null country does not count", () => {
    expect(flagSharing([log({ country: "BR" }), log({ country: null })], SHARING_RULES, now)).toEqual([]);
  });
  it("ignores logs outside the window even when others are inside", () => {
    const logs = [log({ userAgent: "A" }), log({ userAgent: "B" }), log({ userAgent: "C" }), log({ userAgent: "D", hoursAgo: 73 })];
    expect(flagSharing(logs, SHARING_RULES, now)).toEqual([]);
  });
  it("excludes ip 'unknown' and flags 5 distinct ips", () => {
    const four = [1, 2, 3, 4].map((i) => log({ ip: `9.9.9.${i}` }));
    expect(flagSharing([...four, log({ ip: "unknown" })], SHARING_RULES, now)).toEqual([]);
    const r = flagSharing([...four, log({ ip: "9.9.9.5" })], SHARING_RULES, now);
    expect(r[0]).toMatchObject({ ips: 5, reasons: ["ips"] });
  });
  it("groups per user", () => {
    const logs = [log({ userId: "a", country: "BR" }), log({ userId: "a", country: "PT" }), log({ userId: "b", country: "PT" })];
    expect(flagSharing(logs, SHARING_RULES, now).map((f) => f.userId)).toEqual(["a"]);
  });
});
