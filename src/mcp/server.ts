import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import {
  STORE_FAILED,
  createDiagram,
  editDiagram,
  getDiagram,
  type AgentDeps,
} from "@/agent/tools";
import type { ToolResponse } from "@/agent/response";
import { aiCommandSchema } from "@/commands/schema";
import { CAPS } from "@/model/caps";
import { SERVER_INSTRUCTIONS, TOOL_DESCRIPTIONS } from "./instructions";

const commands = z.array(aiCommandSchema).max(CAPS.maxBatchCommands);
const diagram = z.string().max(200);

const result = (r: ToolResponse): CallToolResult => ({
  content: [{ type: "text", text: r.text }],
  ...(r.structured ? { structuredContent: r.structured } : {}),
  isError: r.isError,
});

/** A throwing repo or limit store must not reach the model as raw text. Only the error name is logged. */
async function safely(tool: string, call: () => Promise<ToolResponse>): Promise<CallToolResult> {
  try {
    return result(await call());
  } catch (e) {
    console.error(`mcp: ${tool} failed:`, e instanceof Error ? e.name : "error");
    return result({ isError: true, text: STORE_FAILED });
  }
}

/** Registers the three tools; also used by the route's handler, which owns the server object. */
export function registerTools(server: McpServer, deps: AgentDeps): void {
  server.registerTool(
    "create_diagram",
    {
      description: TOOL_DESCRIPTIONS.create_diagram,
      inputSchema: {
        title: z.string().min(1).max(CAPS.titleLength),
        context: z.string().max(CAPS.contextLength).optional(),
        commands,
      },
      annotations: { destructiveHint: false },
    },
    (input) => safely("create_diagram", () => createDiagram(deps, input)),
  );
  server.registerTool(
    "edit_diagram",
    {
      description: TOOL_DESCRIPTIONS.edit_diagram,
      inputSchema: { diagram, commands },
      annotations: { destructiveHint: true },
    },
    (input) => safely("edit_diagram", () => editDiagram(deps, input)),
  );
  server.registerTool(
    "get_diagram",
    {
      description: TOOL_DESCRIPTIONS.get_diagram,
      inputSchema: { diagram },
      annotations: { readOnlyHint: true },
    },
    (input) => safely("get_diagram", () => getDiagram(deps, input)),
  );
}

export function buildMcpServer(deps: AgentDeps): McpServer {
  const server = new McpServer(
    { name: "loops", version: "1.0.0" },
    { instructions: SERVER_INSTRUCTIONS },
  );
  registerTools(server, deps);
  return server;
}
