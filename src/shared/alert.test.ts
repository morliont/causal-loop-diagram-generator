import { afterEach, describe, expect, it, vi } from "vitest";
import { alertOncePerDay } from "./alert";

afterEach(() => vi.unstubAllEnvs());

describe("alertOncePerDay", () => {
  it("does nothing without ALERT_WEBHOOK_URL", async () => {
    vi.stubEnv("ALERT_WEBHOOK_URL", "");
    const f = vi.fn();
    await alertOncePerDay("a", "msg", f);
    expect(f).not.toHaveBeenCalled();
  });

  it("posts once per key per day", async () => {
    vi.stubEnv("ALERT_WEBHOOK_URL", "https://ntfy.example/topic");
    const f = vi.fn().mockResolvedValue(new Response());
    const day1 = new Date("2026-10-25T10:00:00Z");
    await alertOncePerDay("b", "msg", f, day1);
    await alertOncePerDay("b", "msg", f, day1);
    await alertOncePerDay("b", "msg", f, new Date("2026-10-26T10:00:00Z"));
    expect(f).toHaveBeenCalledTimes(2);
    expect(f.mock.calls[0]?.[0]).toBe("https://ntfy.example/topic");
    expect(f.mock.calls[0]?.[1]?.body).toBe("msg");
  });

  it("swallows a failed send", async () => {
    vi.stubEnv("ALERT_WEBHOOK_URL", "https://ntfy.example/topic");
    const f = vi.fn().mockRejectedValue(new Error("down"));
    await expect(alertOncePerDay("c", "msg", f)).resolves.toBeUndefined();
  });
});
