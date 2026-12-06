import { describe, expect, it } from "vitest";
import { redactAnalyticsProperties, redactUrl } from "./redact";

describe("redactUrl", () => {
  it("replaces the share id", () => {
    expect(redactUrl("https://loops.example.com/d/5fOTOk-QrFxcF_wkEEJPhg")).toBe(
      "https://loops.example.com/d/[id]",
    );
  });

  it("drops the query and hash", () => {
    expect(redactUrl("https://loops.example.com/connect?x=1#top")).toBe(
      "https://loops.example.com/connect",
    );
  });
});

describe("redactAnalyticsProperties", () => {
  it("removes share ids from url properties PostHog derives itself", () => {
    const properties = redactAnalyticsProperties({
      $current_url: "https://loops.example.com/d/5fOTOk-QrFxcF_wkEEJPhg?utm_source=x",
      $pathname: "/d/5fOTOk-QrFxcF_wkEEJPhg",
      $session_entry_url: "https://loops.example.com/d/5fOTOk-QrFxcF_wkEEJPhg",
      $session_entry_pathname: "/d/5fOTOk-QrFxcF_wkEEJPhg",
      $referrer: "https://loops.example.com/d/5fOTOk-QrFxcF_wkEEJPhg",
      $ip: "203.0.113.7",
    });

    expect(properties.$current_url).toBe("https://loops.example.com/d/[id]");
    expect(properties.$pathname).toBe("/d/[id]");
    expect(properties.$session_entry_url).toBe("https://loops.example.com/d/[id]");
    expect(properties.$session_entry_pathname).toBe("/d/[id]");
    expect(properties.$referrer).toBe("https://loops.example.com/d/[id]");
    expect(properties.$ip).toBe("203.0.113.7");
  });

  it("leaves non-URL referrers and ordinary paths alone", () => {
    const properties = redactAnalyticsProperties({
      $referrer: "$direct",
      $pathname: "/connect",
    });

    expect(properties.$referrer).toBe("$direct");
    expect(properties.$pathname).toBe("/connect");
  });
});
