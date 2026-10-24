import { createMcpHandler } from "mcp-handler";
import { getLimits, getRepo, baseUrl } from "@/shared/server";
import { checkRequest } from "@/mcp/guards";
import { SERVER_INSTRUCTIONS } from "@/mcp/instructions";
import { registerTools } from "@/mcp/server";

export const maxDuration = 30;

// mcp-handler builds a fresh stateless server per request.
const handler = createMcpHandler(
  (server) => {
    registerTools(server, {
      repo: getRepo(),
      limits: getLimits(),
      now: () => new Date().toISOString(),
      baseUrl: baseUrl(),
    });
  },
  { serverInfo: { name: "loops", version: "1.0.0" }, instructions: SERVER_INSTRUCTIONS },
  { basePath: "", maxDuration, disableSse: true },
);

async function guarded(req: Request): Promise<Response> {
  const checked = await checkRequest(req);
  return checked instanceof Response ? checked : handler(checked);
}

export { guarded as GET, guarded as POST, guarded as DELETE };
