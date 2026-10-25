import { describe, expect, it } from "vitest";
import type { AgentDeps } from "@/agent/tools";
import { allowAll, createMemoryLimits, type Limits } from "@/limits/limits";
import { createEmptyDiagram } from "@/model/diagram";
import { newUuid } from "@/model/uuid";
import { apiDelete, apiGet, apiPut as apiPutRaw } from "./api";
import { newSharedId, type SharedRecord } from "./record";
import { createMemoryRepo, type SharedRepo } from "./repo";

const NOW = "2026-10-24T10:00:00.000Z";
const LATER = "2026-10-24T11:00:00.000Z";
const IP = "203.0.113.7";

function setup(over: Partial<AgentDeps> = {}) {
  const repo = createMemoryRepo();
  let t = Date.parse(NOW);
  const deps: AgentDeps = {
    repo,
    limits: createMemoryLimits(() => t),
    now: () => LATER,
    baseUrl: "https://loops.test",
    ...over,
  };
  return { deps, repo, tick: (ms: number) => (t += ms) };
}

/** Test shorthand: the route hands apiPut the raw body text. */
const apiPut = (deps: AgentDeps, ip: string, id: string, body: unknown) =>
  apiPutRaw(deps, ip, id, JSON.stringify(body));

async function seed(repo: SharedRepo, title = "Seeded"): Promise<SharedRecord> {
  const diagram = createEmptyDiagram({ id: newUuid(), now: NOW, title });
  const created = await repo.create({
    id: newSharedId(),
    rev: 1,
    diagram,
    writers: [{ rev: 1, by: "agent" }],
    createdAt: NOW,
    updatedAt: NOW,
    lastAccessAt: NOW,
  });
  if (!created.ok) throw new Error("seed failed");
  return created.record;
}

describe("apiGet", () => {
  it("returns rev, diagram and writers", async () => {
    const { deps, repo } = setup();
    const r = await seed(repo);
    const res = await apiGet(deps, IP, r.id, false);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ rev: 1, diagram: r.diagram, writers: r.writers });
  });

  it("returns only the rev when asked", async () => {
    const { deps, repo } = setup();
    const r = await seed(repo);
    expect(await apiGet(deps, IP, r.id, true)).toEqual({ status: 200, body: { rev: 1 } });
  });

  it("404s an unknown id and a malformed id", async () => {
    const { deps } = setup();
    expect((await apiGet(deps, IP, newSharedId(), false)).status).toBe(404);
    expect((await apiGet(deps, IP, "short", false)).status).toBe(404);
  });

  it("refuses the 31st 404 within an hour with 429", async () => {
    const { deps } = setup();
    for (let i = 0; i < 30; i++) {
      expect((await apiGet(deps, IP, newSharedId(), false)).status).toBe(404);
    }
    expect((await apiGet(deps, IP, newSharedId(), false)).status).toBe(429);
    // another address is unaffected
    expect((await apiGet(deps, "198.51.100.1", newSharedId(), false)).status).toBe(404);
  });

  it("refuses the 121st request in a minute with 429", async () => {
    const { deps, repo } = setup();
    const r = await seed(repo);
    for (let i = 0; i < 120; i++) await apiGet(deps, IP, r.id, true);
    expect((await apiGet(deps, IP, r.id, true)).status).toBe(429);
  });

  it("returns 503 when storage throws", async () => {
    const { deps, repo } = setup();
    const r = await seed(repo);
    const broken = { ...repo, get: () => Promise.reject(new Error("redis down")) };
    expect((await apiGet({ ...deps, repo: broken }, IP, r.id, false)).status).toBe(503);
  });

  it("returns 503 when the limiter throws", async () => {
    const limits: Limits = { ...allowAll, allow: () => Promise.reject(new Error("redis down")) };
    const { deps } = setup({ limits });
    const res = await apiGet(deps, IP, newSharedId(), false);
    expect(res.status).toBe(503);
    expect(JSON.stringify(res.body)).not.toContain("redis");
  });
});

describe("apiPut", () => {
  it("writes rev+1, records the site as writer and keeps agentBase", async () => {
    const { deps, repo } = setup();
    const r = await seed(repo);
    await repo.setAgentBase(r.id, 1, r.diagram);
    const diagram = { ...r.diagram, title: "Edited on site" };
    const res = await apiPut(deps, IP, r.id, { baseRev: 1, diagram });
    expect(res).toEqual({ status: 200, body: { rev: 2 } });
    const stored = await repo.get(r.id);
    expect(stored?.rev).toBe(2);
    expect(stored?.diagram.title).toBe("Edited on site");
    expect(stored?.writers.at(-1)).toEqual({ rev: 2, by: "site" });
    expect(stored?.updatedAt).toBe(LATER);
    expect(stored?.agentBase?.rev).toBe(1);
  });

  it("returns 409 with the latest record for a stale baseRev", async () => {
    const { deps, repo } = setup();
    const r = await seed(repo);
    await apiPut(deps, IP, r.id, { baseRev: 1, diagram: { ...r.diagram, title: "A" } });
    const res = await apiPut(deps, IP, r.id, { baseRev: 1, diagram: { ...r.diagram, title: "B" } });
    expect(res.status).toBe(409);
    const body = res.body as { rev: number; diagram: { title: string } };
    expect(body.rev).toBe(2);
    expect(body.diagram.title).toBe("A");
    expect((res.body as { writers: unknown }).writers).toEqual(
      expect.arrayContaining([{ rev: 2, by: "site" }]),
    );
  });

  it("returns 400 for an invalid diagram or body shape", async () => {
    const { deps, repo } = setup();
    const r = await seed(repo);
    expect((await apiPut(deps, IP, r.id, { baseRev: 1, diagram: { nope: true } })).status).toBe(
      400,
    );
    expect((await apiPut(deps, IP, r.id, { baseRev: "1", diagram: r.diagram })).status).toBe(400);
    expect((await apiPut(deps, IP, r.id, null)).status).toBe(400);
  });

  it("returns 400 when the diagram id differs from the record's", async () => {
    const { deps, repo } = setup();
    const r = await seed(repo);
    const other = { ...r.diagram, id: newUuid() };
    expect((await apiPut(deps, IP, r.id, { baseRev: 1, diagram: other })).status).toBe(400);
  });

  it("counts oversize and non-JSON bodies toward the per-IP limit", async () => {
    const { deps, repo } = setup();
    const r = await seed(repo);
    for (let i = 0; i < 60; i++) {
      expect((await apiPutRaw(deps, IP, r.id, null)).status).toBe(413);
      expect((await apiPutRaw(deps, IP, r.id, "{nope")).status).toBe(400);
    }
    expect((await apiPutRaw(deps, IP, r.id, "{nope")).status).toBe(429);
  });

  it("returns 413 over 64 KB", async () => {
    const { deps, repo } = setup();
    const r = await seed(repo);
    const diagram = { ...r.diagram, context: "x".repeat(70_000) };
    expect((await apiPut(deps, IP, r.id, { baseRev: 1, diagram })).status).toBe(413);
  });

  it("returns 404 for an unknown id and counts it", async () => {
    const { deps, repo } = setup();
    const r = await seed(repo);
    const body = { baseRev: 1, diagram: r.diagram };
    for (let i = 0; i < 30; i++) {
      expect((await apiPut(deps, IP, newSharedId(), body)).status).toBe(404);
    }
    expect((await apiPut(deps, IP, newSharedId(), body)).status).toBe(429);
  });

  it("leaves no write-limiter key behind for an unknown id", async () => {
    const { deps, repo } = setup();
    const r = await seed(repo);
    const keys: string[] = [];
    const inner = deps.limits;
    const limits = {
      ...inner,
      allow: (kind: Parameters<typeof inner.allow>[0], key: string) => {
        if (kind === "diagramWrite") keys.push(key);
        return inner.allow(kind, key);
      },
    };
    const body = { baseRev: 1, diagram: r.diagram };
    expect((await apiPut({ ...deps, limits }, IP, newSharedId(), body)).status).toBe(404);
    expect(keys).toEqual([]);
    expect((await apiPut({ ...deps, limits }, IP, r.id, body)).status).toBe(200);
    expect(keys).toEqual([r.id]);
  });

  it("shares the per-diagram write limit and refuses the 31st write in a minute", async () => {
    const { deps, repo } = setup();
    const r = await seed(repo);
    let rev = 1;
    for (let i = 0; i < 30; i++) {
      const res = await apiPut(deps, `10.0.0.${i}`, r.id, { baseRev: rev, diagram: r.diagram });
      expect(res.status).toBe(200);
      rev++;
    }
    const res = await apiPut(deps, "10.0.1.1", r.id, { baseRev: rev, diagram: r.diagram });
    expect(res.status).toBe(429);
  });

  it("returns 503 when storage throws", async () => {
    const { deps, repo } = setup();
    const r = await seed(repo);
    const broken = { ...repo, replace: () => Promise.reject(new Error("redis down")) };
    const res = await apiPut({ ...deps, repo: broken }, IP, r.id, {
      baseRev: 1,
      diagram: r.diagram,
    });
    expect(res.status).toBe(503);
  });
});

describe("404 budget", () => {
  it("refuses every request from a spent IP, hits included, until the window resets", async () => {
    const { deps, repo, tick } = setup();
    const r = await seed(repo);
    for (let i = 0; i < 30; i++)
      expect((await apiGet(deps, IP, newSharedId(), false)).status).toBe(404);
    expect((await apiGet(deps, IP, newSharedId(), false)).status).toBe(429);
    expect((await apiGet(deps, IP, r.id, false)).status).toBe(429);
    expect((await apiGet(deps, IP, r.id, true)).status).toBe(429);
    expect((await apiDelete(deps, IP, r.id)).status).toBe(429);
    expect((await apiGet(deps, "198.51.100.1", r.id, false)).status).toBe(200);
    tick(60 * 60_000 + 1);
    expect((await apiGet(deps, IP, r.id, false)).status).toBe(200);
  });
});

describe("apiDelete", () => {
  it("removes the record: 204, then GET is 404", async () => {
    const { deps, repo } = setup();
    const r = await seed(repo);
    expect(await apiDelete(deps, IP, r.id)).toEqual({ status: 204 });
    expect((await apiGet(deps, IP, r.id, false)).status).toBe(404);
  });

  it("404s an unknown id", async () => {
    const { deps } = setup();
    expect((await apiDelete(deps, IP, newSharedId())).status).toBe(404);
  });
});
