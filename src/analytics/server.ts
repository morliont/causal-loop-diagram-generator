import { createHash } from "node:crypto";
import { POSTHOG_HOST, POSTHOG_KEY } from "./config";

export type McpOutcome = "ok" | "error" | "failed";

/** Coarse client buckets; never more specific than the client family. */
export type McpClientClass = "claude-desktop" | "cursor" | "mcp-inspector" | "other";

/** Anonymous context for one /mcp request. No raw session id ever leaves this module. */
export interface McpUsageContext {
  clientClass: McpClientClass;
  /** First 8 hex chars of sha256(session id), when the request carried one. */
  sessionHash?: string;
}

/** Coarse bucket from the User-Agent; absent or unrecognised agents are "other". */
export function clientClassFromUserAgent(userAgent: string | null | undefined): McpClientClass {
  const ua = userAgent?.toLowerCase() ?? "";
  if (ua.includes("claude")) return "claude-desktop";
  if (ua.includes("cursor")) return "cursor";
  if (ua.includes("inspector")) return "mcp-inspector";
  return "other";
}

/** One-way, truncated hash: enough to count distinct sessions, useless for tracing a person. */
export function sessionHashFromId(sessionId: string | null | undefined): string | undefined {
  const id = sessionId?.trim();
  if (!id) return undefined;
  return createHash("sha256").update(id, "utf8").digest("hex").slice(0, 8);
}

/** The anonymous usage context of a request, from its User-Agent and session header only. */
export function usageContextFromHeaders(headers: Headers): McpUsageContext {
  const sessionHash = sessionHashFromId(headers.get("mcp-session-id"));
  return {
    clientClass: clientClassFromUserAgent(headers.get("user-agent")),
    ...(sessionHash !== undefined ? { sessionHash } : {}),
  };
}

/** The distinct id for a request that carried no session id: nothing links those calls. */
export const MCP_STATELESS_DISTINCT_ID = "loops-mcp-unknown";

/**
 * The person one MCP call belongs to. A request with a session hash becomes a stable
 * per-session person, so a session-ful client returning on another day is one returning
 * person instead of an anonymous dot; stateless calls keep the fixed fallback id.
 */
export function mcpDistinctId(usage?: McpUsageContext): string {
  if (usage?.sessionHash !== undefined) return `mcp-caller-${usage.sessionHash}`;
  return MCP_STATELESS_DISTINCT_ID;
}

/** The exact shape PostHog's /capture/ endpoint expects for one MCP tool call. */
export function mcpCapturePayload(
  tool: string,
  outcome: McpOutcome,
  bytes: number,
  usage?: McpUsageContext,
) {
  return {
    api_key: POSTHOG_KEY,
    event: "mcp_tool_call",
    distinct_id: mcpDistinctId(usage),
    properties: {
      tool,
      outcome,
      bytes,
      ...(usage
        ? {
            client_class: usage.clientClass,
            ...(usage.sessionHash !== undefined ? { session_hash: usage.sessionHash } : {}),
          }
        : {}),
    },
  };
}

/**
 * Fire-and-forget usage capture: never awaited, never throws, silent on failure. The MCP
 * response path must not depend on PostHog being reachable. Tests stay offline on purpose.
 */
export function captureMcpToolCall(
  tool: string,
  outcome: McpOutcome,
  bytes: number,
  usage?: McpUsageContext,
): void {
  if (!POSTHOG_KEY) return;
  if (process.env.NODE_ENV === "test" || process.env.VITEST) return;
  void fetch(`${POSTHOG_HOST}/capture/`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(mcpCapturePayload(tool, outcome, bytes, usage)),
  }).catch(() => {});
}
