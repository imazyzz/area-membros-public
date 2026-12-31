import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/webhooks", () => ({ MAX_BODY_BYTES: 1_000_000, handleWebhook: vi.fn(async () => ({ status: 200 })) }));
vi.mock("next/server", () => ({ after: () => {} }));

const { POST } = await import("@/app/api/webhooks/[gateway]/route");
const { handleWebhook } = await import("@/server/webhooks");

describe("webhook route", () => {
  it("413 on oversized content-length without reading the body", async () => {
    const req = new Request("http://x/api/webhooks/cakto", { method: "POST", body: "{}", headers: { "content-length": "1000001" } });
    const res = await POST(req, { params: Promise.resolve({ gateway: "cakto" }) });
    expect(res.status).toBe(413);
    expect(handleWebhook).not.toHaveBeenCalled();
  });
});
