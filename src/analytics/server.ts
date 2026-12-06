import { POSTHOG_HOST, POSTHOG_KEY } from "./config";

export type McpOutcome = "ok" | "error" | "failed";

/** The exact shape PostHog's /capture/ endpoint expects for one MCP tool call. */
export function mcpCapturePayload(tool: string, outcome: McpOutcome, bytes: number) {
  return {
    api_key: POSTHOG_KEY,
    event: "mcp_tool_call",
    distinct_id: "loops-mcp-unknown",
    properties: { tool, outcome, bytes },
  };
}

/**
 * Fire-and-forget usage capture: never awaited, never throws, silent on failure. The MCP
 * response path must not depend on PostHog being reachable. Tests stay offline on purpose.
 */
export function captureMcpToolCall(tool: string, outcome: McpOutcome, bytes: number): void {
  if (!POSTHOG_KEY) return;
  if (process.env.NODE_ENV === "test" || process.env.VITEST) return;
  void fetch(`${POSTHOG_HOST}/capture/`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(mcpCapturePayload(tool, outcome, bytes)),
  }).catch(() => {});
}
