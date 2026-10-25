import { z } from "zod";
import type { AgentDeps } from "@/agent/tools";
import { loadDiagram } from "@/analysis/load";
import type { LimitKind } from "@/limits/limits";
import { CAPS } from "@/model/caps";
import { pushWriter, SHARED_ID, type SharedRecord } from "./record";

/** The site's API for shared diagrams (spec §6, §9). Pure over deps; the route adapts Request. */

export const MAX_REQUEST_BYTES = CAPS.requestBodyBytes;

interface ApiResult<S extends number> {
  status: S;
  body?: unknown;
}

const TOO_MANY = { error: "Too many requests. Please try again in a moment." };
const NOT_FOUND = {
  error:
    "That diagram is no longer on the server. Diagrams are removed 90 days after they were last used.",
};
/** Generic on purpose: no storage detail leaves the server. */
const UNAVAILABLE = { error: "The service is unavailable. Please try again." };

const tooMany = (): ApiResult<429> => ({ status: 429, body: TOO_MANY });

/** Counts a miss toward the per-IP 404 limit: 404, or 429 once the limit is spent. */
async function notFound(deps: AgentDeps, ip: string): Promise<ApiResult<404 | 429>> {
  if (!(await deps.limits.allow("site404", ip))) return tooMany();
  return { status: 404, body: NOT_FOUND };
}

/** A storage or limiter failure becomes a bare 503; only the error name is logged. */
function unavailable(e: unknown): ApiResult<503> {
  console.error("shared api: storage failure:", e instanceof Error ? e.name : "error");
  return { status: 503, body: UNAVAILABLE };
}

const counted = (deps: AgentDeps, kind: LimitKind, key: string) => deps.limits.allow(kind, key);

/** The per-IP gate: the request limit, then a spent 404 budget blocks everything, hits too. */
async function ipAllowed(deps: AgentDeps, ip: string): Promise<boolean> {
  if (!(await counted(deps, "siteIp", ip))) return false;
  return !(await deps.limits.exhausted("site404", ip));
}

export async function apiGet(
  deps: AgentDeps,
  ip: string,
  id: string,
  revOnly: boolean,
): Promise<ApiResult<200 | 404 | 429 | 503>> {
  try {
    if (!(await ipAllowed(deps, ip))) return tooMany();
    if (!SHARED_ID.test(id)) return await notFound(deps, ip);
    if (revOnly) {
      const rev = await deps.repo.getRev(id);
      if (rev === null) return await notFound(deps, ip);
      return { status: 200, body: { rev } };
    }
    const record = await deps.repo.get(id);
    if (!record) return await notFound(deps, ip);
    return {
      status: 200,
      body: { rev: record.rev, diagram: record.diagram, writers: record.writers },
    };
  } catch (e) {
    return unavailable(e);
  }
}

const putBody = z.object({ baseRev: z.number().int().min(1), diagram: z.unknown() });

const latest = (r: SharedRecord) => ({ rev: r.rev, diagram: r.diagram, writers: r.writers });

/** `raw` is the request body text, or null when it went over the size cap. */
export async function apiPut(
  deps: AgentDeps,
  ip: string,
  id: string,
  raw: string | null,
): Promise<ApiResult<200 | 400 | 404 | 409 | 413 | 429 | 503 | 507>> {
  try {
    if (!(await ipAllowed(deps, ip))) return tooMany();
    if (!SHARED_ID.test(id)) return await notFound(deps, ip);
    // `raw` is null when the route already found the body over the cap.
    if (raw === null || new TextEncoder().encode(raw).length > MAX_REQUEST_BYTES) {
      return { status: 413, body: { error: "Request too large." } };
    }
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return { status: 400, body: { error: "The request body is not valid JSON." } };
    }
    const shape = putBody.safeParse(body);
    if (!shape.success) return { status: 400, body: { error: "Expected { baseRev, diagram }." } };
    const loaded = loadDiagram(shape.data.diagram);
    if (!loaded.ok) return { status: 400, body: { error: `Invalid diagram: ${loaded.error}` } };
    // Existence first: unknown ids must not create limiter keys.
    const current = await deps.repo.get(id);
    if (!current) return await notFound(deps, ip);
    if (!(await counted(deps, "diagramWrite", id))) return tooMany();
    if (loaded.value.id !== current.diagram.id) {
      return { status: 400, body: { error: "The diagram id does not match the shared diagram." } };
    }
    if (shape.data.baseRev !== current.rev) return { status: 409, body: latest(current) };

    const next: SharedRecord = {
      ...current,
      rev: current.rev + 1,
      diagram: loaded.value,
      updatedAt: deps.now(),
    };
    next.writers = pushWriter(next, "site");
    const written = await deps.repo.replace(id, current.rev, next);
    if (written.ok) return { status: 200, body: { rev: written.record.rev } };
    switch (written.reason) {
      case "conflict": {
        // Someone wrote between our read and the compare-and-set.
        const fresh = await deps.repo.get(id);
        return fresh ? { status: 409, body: latest(fresh) } : await notFound(deps, ip);
      }
      case "missing":
        return await notFound(deps, ip);
      case "tooLarge":
        return { status: 413, body: { error: "The diagram is too large to store." } };
      case "full":
        return { status: 507, body: { error: "The server is full. Please try again later." } };
    }
  } catch (e) {
    return unavailable(e);
  }
}

export async function apiDelete(
  deps: AgentDeps,
  ip: string,
  id: string,
): Promise<ApiResult<204 | 404 | 429 | 503>> {
  try {
    if (!(await ipAllowed(deps, ip))) return tooMany();
    if (!SHARED_ID.test(id)) return await notFound(deps, ip);
    if (!(await deps.repo.remove(id))) return await notFound(deps, ip);
    return { status: 204 };
  } catch (e) {
    return unavailable(e);
  }
}
