import { describe, expect, it } from "vitest";
import { POSTHOG_HOST, POSTHOG_KEY } from "./config";
import {
  MCP_STATELESS_DISTINCT_ID,
  clientClassFromUserAgent,
  mcpCapturePayload,
  mcpDistinctId,
  sessionHashFromId,
  usageContextFromHeaders,
} from "./server";

describe("mcpCapturePayload", () => {
  it("matches PostHog's /capture/ body with the fixed pseudonymous id when stateless", () => {
    expect(mcpCapturePayload("create_diagram", "ok", 1234)).toEqual({
      api_key: POSTHOG_KEY,
      event: "mcp_tool_call",
      distinct_id: "loops-mcp-unknown",
      properties: { tool: "create_diagram", outcome: "ok", bytes: 1234 },
    });
  });

  it("adds the coarse client class and anonymous session hash when available", () => {
    expect(
      mcpCapturePayload("get_diagram", "error", 0, {
        clientClass: "claude-desktop",
        sessionHash: "93da3395",
      }),
    ).toEqual({
      api_key: POSTHOG_KEY,
      event: "mcp_tool_call",
      distinct_id: "mcp-caller-93da3395",
      properties: {
        tool: "get_diagram",
        outcome: "error",
        bytes: 0,
        client_class: "claude-desktop",
        session_hash: "93da3395",
      },
    });
  });

  it("omits the session hash when the request had no session id", () => {
    const properties = mcpCapturePayload("edit_diagram", "ok", 12, {
      clientClass: "other",
    }).properties;
    expect(properties).toEqual({
      tool: "edit_diagram",
      outcome: "ok",
      bytes: 12,
      client_class: "other",
    });
    expect("session_hash" in properties).toBe(false);
  });

  it("sends events to the EU cloud", () => {
    expect(POSTHOG_HOST).toBe("https://eu.i.posthog.com");
  });
});

describe("mcpDistinctId", () => {
  it("pins a session-ful call to a distinct person derived from the session hash", () => {
    expect(mcpDistinctId({ clientClass: "mcp-inspector", sessionHash: "93da3395" })).toBe(
      "mcp-caller-93da3395",
    );
  });

  it("keeps the same person across two calls that share a session hash", () => {
    const first = mcpDistinctId({ clientClass: "cursor", sessionHash: "8311f474" });
    const later = mcpDistinctId({ clientClass: "cursor", sessionHash: "8311f474" });
    expect(later).toBe(first);
    expect(first).not.toBe(MCP_STATELESS_DISTINCT_ID);
  });

  it("falls back to the fixed id for stateless calls, with or without usage context", () => {
    expect(mcpDistinctId()).toBe("loops-mcp-unknown");
    expect(mcpDistinctId({ clientClass: "other" })).toBe("loops-mcp-unknown");
    expect(MCP_STATELESS_DISTINCT_ID).toBe("loops-mcp-unknown");
  });

  it("never carries the raw session id, only its 8-hex hash", () => {
    const usage = usageContextFromHeaders(new Headers({ "mcp-session-id": "session-abc123" }));
    expect(mcpDistinctId(usage)).toBe("mcp-caller-93da3395");
    expect(mcpDistinctId(usage)).not.toContain("session-abc123");
  });
});

describe("clientClassFromUserAgent", () => {
  it.each([
    ["Claude/1.2.3 (macOS)", "claude-desktop"],
    ["claude-desktop/0.7", "claude-desktop"],
    ["Cursor/0.48.7", "cursor"],
    ["mcp-inspector/0.21.0", "mcp-inspector"],
    ["curl/8.18.0", "other"],
    ["", "other"],
    [null, "other"],
  ])("buckets %s as %s", (userAgent, expected) => {
    expect(clientClassFromUserAgent(userAgent)).toBe(expected);
  });
});

describe("sessionHashFromId", () => {
  it("is the first 8 hex chars of sha256 and never the raw session id", () => {
    expect(sessionHashFromId("session-abc123")).toBe("93da3395");
    expect(sessionHashFromId("session-abc123")).not.toContain("session-abc123");
  });

  it("is absent for a missing or blank header", () => {
    expect(sessionHashFromId(null)).toBeUndefined();
    expect(sessionHashFromId("   ")).toBeUndefined();
  });
});

describe("usageContextFromHeaders", () => {
  it("reads only the User-Agent and mcp-session-id headers", () => {
    const headers = new Headers({
      "user-agent": "Cursor/0.48.7",
      "mcp-session-id": "sess-xyz",
      "x-forwarded-for": "203.0.113.9",
      cookie: "a=b",
    });
    expect(usageContextFromHeaders(headers)).toEqual({
      clientClass: "cursor",
      sessionHash: "8311f474",
    });
    expect(JSON.stringify(usageContextFromHeaders(headers))).not.toMatch(
      /sess-xyz|203\.0\.113\.9|a=b/,
    );
  });

  it("still buckets a request without either header", () => {
    expect(usageContextFromHeaders(new Headers())).toEqual({ clientClass: "other" });
  });
});
