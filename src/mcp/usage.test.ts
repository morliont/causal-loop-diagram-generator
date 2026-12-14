import { describe, expect, it, vi, beforeEach } from "vitest";
import { allowAll } from "@/limits/limits";
import { createMemoryRepo } from "@/shared/repo";
import { captureMcpToolCall } from "@/analytics/server";
import type { AgentDeps } from "@/agent/tools";
import { handleMcp } from "./handle";

vi.mock("@/analytics/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/analytics/server")>();
  return { ...actual, captureMcpToolCall: vi.fn() };
});

const capture = vi.mocked(captureMcpToolCall);

const deps = (): AgentDeps => ({
  repo: createMemoryRepo(),
  limits: allowAll,
  now: () => "2026-10-24T10:00:00.000Z",
  baseUrl: "https://loops.example.com",
});

const missingId = "CCCCCCCCCCCCCCCCCCCCCC";

function callTool(headers: Record<string, string>): Request {
  return new Request("https://loops.example.com/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "get_diagram", arguments: { diagram: missingId } },
    }),
  });
}

describe("usage capture from the /mcp request", () => {
  beforeEach(() => capture.mockClear());

  it("records the coarse client class and one-way session hash", async () => {
    const res = await handleMcp(
      callTool({ "user-agent": "Claude/1.2.3", "mcp-session-id": "session-abc123" }),
      deps,
    );
    expect(res.status).toBe(200);
    await res.text();
    expect(capture).toHaveBeenCalledWith("get_diagram", "error", 0, {
      clientClass: "claude-desktop",
      sessionHash: "93da3395",
    });
  });

  it("records a health checker as other with no session hash", async () => {
    const res = await handleMcp(callTool({ "user-agent": "curl/8.18.0" }), deps);
    expect(res.status).toBe(200);
    await res.text();
    expect(capture).toHaveBeenCalledWith("get_diagram", "error", 0, {
      clientClass: "other",
    });
  });
});
