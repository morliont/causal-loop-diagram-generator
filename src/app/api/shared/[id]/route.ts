import type { AgentDeps } from "@/agent/tools";
import { apiDelete, apiGet, apiPut, MAX_REQUEST_BYTES } from "@/shared/api";
import { readCapped } from "@/shared/readCapped";
import { getLimits, getRepo } from "@/shared/server";

export const maxDuration = 30;

type Ctx = { params: Promise<{ id: string }> };

/**
 * The client address for the per-IP limits. Only trustworthy behind Vercel, which sets
 * x-forwarded-for to the real client; anywhere else a caller can spoof it, and requests
 * without either header all share the single "unknown" bucket.
 */
function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || req.headers.get("x-real-ip")?.trim() || "unknown";
}

function send(status: number, body?: unknown): Response {
  const headers = { "Cache-Control": "no-store" };
  if (status === 204 || body === undefined) return new Response(null, { status, headers });
  return Response.json(body, { status, headers });
}

const unavailable = () => send(503, { error: "The service is unavailable. Please try again." });

/** Any throw (params, body read, storage setup) becomes the generic 503; only the name is logged. */
function guarded(run: (req: Request, id: string, deps: AgentDeps) => Promise<Response>) {
  return async (req: Request, ctx: Ctx): Promise<Response> => {
    try {
      const deps: AgentDeps = {
        repo: getRepo(),
        limits: getLimits(),
        now: () => new Date().toISOString(),
        baseUrl: "", // the site API never builds links
      };
      const { id } = await ctx.params;
      return await run(req, id, deps);
    } catch (e) {
      console.error("shared api: request failed:", e instanceof Error ? e.name : "error");
      return unavailable();
    }
  };
}

export const GET = guarded(async (req, id, deps) => {
  const revOnly = new URL(req.url).searchParams.has("rev");
  const res = await apiGet(deps, clientIp(req), id, revOnly);
  return send(res.status, res.body);
});

export const PUT = guarded(async (req, id, deps) => {
  // apiPut counts the per-IP limit first, so the body is read, capped, and passed on.
  const read = await readCapped(req, MAX_REQUEST_BYTES);
  const res = await apiPut(deps, clientIp(req), id, read.ok ? read.text : null);
  return send(res.status, res.body);
});

export const DELETE = guarded(async (req, id, deps) => {
  const res = await apiDelete(deps, clientIp(req), id);
  return send(res.status, res.body);
});
