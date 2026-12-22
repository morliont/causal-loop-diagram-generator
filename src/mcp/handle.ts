import { createMcpHandler } from "mcp-handler";
import type { AgentDeps } from "@/agent/tools";
import { usageContextFromHeaders } from "@/analytics/server";
import { checkRequest, jsonRpcError } from "./guards";
import { SERVER_INSTRUCTIONS } from "./instructions";
import { registerTools } from "./server";
import { SERVER_VERSION } from "./version";
import { browserPage } from "./welcome";

/**
 * Guards, then the stateless MCP handler. Dependencies are resolved before the handler runs,
 * because mcp-handler 1.1.0 hung until the platform timeout when its initializer threw; kept for 2.x.
 */
export async function handleMcp(req: Request, resolveDeps: () => AgentDeps): Promise<Response> {
  const checked = await checkRequest(req);
  if (checked instanceof Response) return checked;
  // A browser opening this URL gets the welcome page, not the machine refusal (issue #66);
  // every other shape falls through unchanged. Before deps, so the page needs no storage.
  const page = browserPage(checked);
  if (page) return page;
  let deps: AgentDeps;
  try {
    deps = resolveDeps();
  } catch (e) {
    console.error("mcp: could not resolve dependencies:", e instanceof Error ? e.name : "error");
    return jsonRpcError(500, -32603, "Internal error");
  }
  const handler = createMcpHandler(
    (server) => registerTools(server, deps, usageContextFromHeaders(checked.headers)),
    {
      serverInfo: { name: "loops", version: SERVER_VERSION },
      instructions: SERVER_INSTRUCTIONS,
      // Nothing here ever changes the tool or resource lists, so no list_changed notifications.
      // The SDK would otherwise advertise them, and a 2026-07-28 client then holds a
      // subscriptions/listen stream open until the platform kills the function at maxDuration.
      capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
    },
  );
  return handler(checked);
}
