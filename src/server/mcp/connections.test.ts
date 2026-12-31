import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { redirectTarget } = await import("./connections");

describe("redirectTarget", () => {
  it("treats loopback http(s) callbacks as local", () => {
    expect(redirectTarget("http://127.0.0.1:49153/callback")).toEqual({ destination: "http://127.0.0.1:49153", loopback: true });
    expect(redirectTarget("http://localhost:3000/cb")).toEqual({ destination: "http://localhost:3000", loopback: true });
    expect(redirectTarget("http://[::1]:8080/cb")?.loopback).toBe(true);
  });

  it("flags any other destination, including look-alikes and custom schemes", () => {
    expect(redirectTarget("https://attacker.example/cb")).toEqual({ destination: "https://attacker.example", loopback: false });
    expect(redirectTarget("https://localhost.attacker.example/cb")?.loopback).toBe(false);
    expect(redirectTarget("cursor://anysphere.cursor/oauth")?.loopback).toBe(false);
  });

  it("refuses a missing or unparseable destination", () => {
    expect(redirectTarget(null)).toBeNull();
    expect(redirectTarget("not a url")).toBeNull();
  });
});
