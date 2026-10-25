import { createMcpHandler } from "mcp-handler";
import type { AgentDeps } from "@/agent/tools";
import { checkRequest, jsonRpcError } from "./guards";
import { SERVER_INSTRUCTIONS } from "./instructions";
import { registerTools } from "./server";

/**
 * Guards, then the stateless MCP handler. Dependencies are resolved before the handler runs,
 * because mcp-handler 1.1.0 hangs until the platform timeout when its initializer throws.
 */
export async function handleMcp(req: Request, resolveDeps: () => AgentDeps): Promise<Response> {
  const checked = await checkRequest(req);
  if (checked instanceof Response) return checked;
  let deps: AgentDeps;
  try {
    deps = resolveDeps();
  } catch (e) {
    console.error("mcp: could not resolve dependencies:", e instanceof Error ? e.name : "error");
    return jsonRpcError(500, -32603, "Internal error");
  }
  const handler = createMcpHandler(
    (server) => registerTools(server, deps),
    { serverInfo: { name: "loops", version: "1.0.0" }, instructions: SERVER_INSTRUCTIONS },
    { basePath: "", maxDuration: 30, disableSse: true },
  );
  return handler(checked);
}
