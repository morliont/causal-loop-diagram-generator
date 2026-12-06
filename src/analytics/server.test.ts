import { describe, expect, it } from "vitest";
import { POSTHOG_HOST, POSTHOG_KEY } from "./config";
import { mcpCapturePayload } from "./server";

describe("mcpCapturePayload", () => {
  it("matches PostHog's /capture/ body with the fixed pseudonymous id", () => {
    expect(mcpCapturePayload("create_diagram", "ok", 1234)).toEqual({
      api_key: POSTHOG_KEY,
      event: "mcp_tool_call",
      distinct_id: "loops-mcp-unknown",
      properties: { tool: "create_diagram", outcome: "ok", bytes: 1234 },
    });
  });

  it("sends events to the EU cloud", () => {
    expect(POSTHOG_HOST).toBe("https://eu.i.posthog.com");
  });
});
