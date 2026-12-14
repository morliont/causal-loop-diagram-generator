import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from "@modelcontextprotocol/ext-apps/server";
import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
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
import { captureMcpToolCall, type McpUsageContext } from "@/analytics/server";
import { SERVER_INSTRUCTIONS, TOOL_DESCRIPTIONS } from "./instructions";
import { SERVER_VERSION } from "./version";
import { VIEW_CSP, VIEW_URI, viewHtml } from "./view";

const commands = z.array(aiCommandSchema).max(CAPS.maxBatchCommands);
const diagram = z.string().max(200);

/** Every tool shows its result in the in-chat view; registerAppTool also sets the legacy "ui/resourceUri" key. */
const showsView = { ui: { resourceUri: VIEW_URI } };

const result = (r: ToolResponse): CallToolResult => ({
  content: [{ type: "text", text: r.text }],
  ...(r.structured ? { structuredContent: r.structured } : {}),
  isError: r.isError,
});

/** A throwing repo or limit store must not reach the model as raw text. Only the error name is logged. */
async function safely(
  tool: string,
  usage: McpUsageContext | undefined,
  call: () => Promise<ToolResponse>,
): Promise<CallToolResult> {
  try {
    const r = await call();
    // Content-free on purpose (spec §9.4, /privacy): tool, outcome, size. No ids, titles or text.
    console.info(`mcp: tool=${tool} outcome=${r.isError ? "error" : "ok"} bytes=${r.bytes ?? 0}`);
    captureMcpToolCall(tool, r.isError ? "error" : "ok", r.bytes ?? 0, usage);
    return result(r);
  } catch (e) {
    console.error(`mcp: ${tool} failed:`, e instanceof Error ? e.name : "error");
    console.info(`mcp: tool=${tool} outcome=failed bytes=0`);
    captureMcpToolCall(tool, "failed", 0, usage);
    return result({ isError: true, text: STORE_FAILED });
  }
}

/** Registers the three tools and their view; also used by the route's handler, which owns the server object. */
export function registerTools(server: McpServer, deps: AgentDeps, usage?: McpUsageContext): void {
  registerAppResource(
    server,
    "Diagram view",
    VIEW_URI,
    {
      description: "Shows the diagram, its loops and a link to open it.",
      _meta: { ui: { csp: VIEW_CSP } },
    },
    () => ({
      contents: [
        {
          uri: VIEW_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: viewHtml(),
          _meta: { ui: { csp: VIEW_CSP } },
        },
      ],
    }),
  );
  registerAppTool(
    server,
    "create_diagram",
    {
      title: "Create diagram",
      description: TOOL_DESCRIPTIONS.create_diagram,
      inputSchema: z.object({
        title: z.string().min(1).max(CAPS.titleLength),
        context: z.string().max(CAPS.contextLength).optional(),
        commands,
      }),
      // Each call stores a new diagram, so a repeat is not a no-op.
      annotations: { destructiveHint: false, idempotentHint: false, openWorldHint: false },
      _meta: showsView,
    },
    (input) => safely("create_diagram", usage, () => createDiagram(deps, input)),
  );
  registerAppTool(
    server,
    "edit_diagram",
    {
      title: "Edit diagram",
      description: TOOL_DESCRIPTIONS.edit_diagram,
      inputSchema: z.object({ diagram, commands }),
      annotations: { destructiveHint: true, idempotentHint: false, openWorldHint: false },
      _meta: showsView,
    },
    (input) => safely("edit_diagram", usage, () => editDiagram(deps, input)),
  );
  registerAppTool(
    server,
    "get_diagram",
    {
      title: "Read diagram",
      description: TOOL_DESCRIPTIONS.get_diagram,
      inputSchema: z.object({ diagram }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
      _meta: showsView,
    },
    (input) => safely("get_diagram", usage, () => getDiagram(deps, input)),
  );
}

export function buildMcpServer(deps: AgentDeps, usage?: McpUsageContext): McpServer {
  const server = new McpServer(
    { name: "loops", version: SERVER_VERSION },
    { instructions: SERVER_INSTRUCTIONS },
  );
  registerTools(server, deps, usage);
  return server;
}
