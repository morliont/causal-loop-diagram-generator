import { baseUrl, getLimits, getRepo } from "@/shared/server";
import { handleMcp } from "@/mcp/handle";

export const maxDuration = 30;

function handle(req: Request): Promise<Response> {
  return handleMcp(req, () => ({
    repo: getRepo(),
    limits: getLimits(),
    now: () => new Date().toISOString(),
    baseUrl: baseUrl(),
  }));
}

export { handle as GET, handle as POST, handle as DELETE };
