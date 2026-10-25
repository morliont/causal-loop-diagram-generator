import { describe, expect, it } from "vitest";
import { redactUrl } from "./SiteAnalytics";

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
