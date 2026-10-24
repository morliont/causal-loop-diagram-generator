import { apiDelete, apiGet, apiPut, MAX_REQUEST_BYTES } from "@/shared/api";
import { baseUrl, getLimits, getRepo } from "@/shared/server";
import type { AgentDeps } from "@/agent/tools";

export const maxDuration = 30;

type Ctx = { params: Promise<{ id: string }> };

/** Vercel overwrites x-forwarded-for with the real client address; the first entry is it. */
function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || req.headers.get("x-real-ip")?.trim() || "unknown";
}

function send(status: number, body?: unknown): Response {
  const headers = { "Cache-Control": "no-store" };
  if (status === 204 || body === undefined) return new Response(null, { status, headers });
  return Response.json(body, { status, headers });
}

function resolveDeps(): AgentDeps | null {
  try {
    return {
      repo: getRepo(),
      limits: getLimits(),
      now: () => new Date().toISOString(),
      baseUrl: baseUrl(),
    };
  } catch (e) {
    console.error(
      "shared api: could not resolve dependencies:",
      e instanceof Error ? e.name : "error",
    );
    return null;
  }
}

const unavailable = () => send(503, { error: "The service is unavailable. Please try again." });

export async function GET(req: Request, ctx: Ctx): Promise<Response> {
  const deps = resolveDeps();
  if (!deps) return unavailable();
  const { id } = await ctx.params;
  const revOnly = new URL(req.url).searchParams.has("rev");
  const res = await apiGet(deps, clientIp(req), id, revOnly);
  return send(res.status, res.body);
}

export async function PUT(req: Request, ctx: Ctx): Promise<Response> {
  const deps = resolveDeps();
  if (!deps) return unavailable();
  const { id } = await ctx.params;
  if (Number(req.headers.get("content-length")) > MAX_REQUEST_BYTES) {
    return send(413, { error: "Request too large." });
  }
  const text = await req.text();
  if (new TextEncoder().encode(text).byteLength > MAX_REQUEST_BYTES) {
    return send(413, { error: "Request too large." });
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return send(400, { error: "The request body is not valid JSON." });
  }
  const res = await apiPut(deps, clientIp(req), id, body);
  return send(res.status, res.body);
}

export async function DELETE(req: Request, ctx: Ctx): Promise<Response> {
  const deps = resolveDeps();
  if (!deps) return unavailable();
  const { id } = await ctx.params;
  const res = await apiDelete(deps, clientIp(req), id);
  return send(res.status, res.body);
}
