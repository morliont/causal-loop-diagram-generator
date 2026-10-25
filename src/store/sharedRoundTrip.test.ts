import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentDeps } from "@/agent/tools";
import { createMemoryLimits } from "@/limits/limits";
import { createEmptyDiagram } from "@/model/diagram";
import { newUuid } from "@/model/uuid";
import { apiGet, apiPut } from "@/shared/api";
import { newSharedId } from "@/shared/record";
import { createMemoryRepo } from "@/shared/repo";
import { importShared } from "./sharedOpen";
import { openSharedSession } from "./sharedSession";
import type { KeyValueStore } from "./storage";

const NOW = "2026-10-24T10:00:00.000Z";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function memoryStore() {
  const map = new Map<string, unknown>();
  const kv: KeyValueStore = {
    get: async (k) => structuredClone(map.get(k)),
    setMany: async (e) => e.forEach(([k, v]) => map.set(k, structuredClone(v))),
    delMany: async (ks) => ks.forEach((k) => map.delete(k)),
    keys: async () => [...map.keys()],
  };
  return kv;
}

/** The real site API over the in-memory repo, behind a fetch. */
function apiFetch(deps: AgentDeps) {
  return (async (url: string, init?: RequestInit) => {
    const [path, query] = url.split("?");
    const id = path!.split("/").pop()!;
    const res =
      init?.method === "PUT"
        ? await apiPut(deps, "1.2.3.4", id, init.body as string)
        : await apiGet(deps, "1.2.3.4", id, query === "rev");
    return new Response(res.body === undefined ? null : JSON.stringify(res.body), {
      status: res.status,
    });
  }) as unknown as typeof fetch;
}

describe("import, edit, push against the real API", () => {
  it("a site edit of an opened shared diagram is accepted (200, rev 2)", async () => {
    const repo = createMemoryRepo();
    const deps: AgentDeps = {
      repo,
      limits: createMemoryLimits(() => Date.parse(NOW)),
      now: () => NOW,
      baseUrl: "https://loops.test",
    };
    const sharedId = newSharedId();
    const diagram = createEmptyDiagram({ id: newUuid(), now: NOW, title: "From chat" });
    await repo.create({
      id: sharedId,
      rev: 1,
      diagram,
      writers: [{ rev: 1, by: "agent" }],
      createdAt: NOW,
      updatedAt: NOW,
      lastAccessAt: NOW,
    });
    const kv = memoryStore();
    const fetchFn = apiFetch(deps);
    const localId = newUuid();
    const opened = await importShared(kv, fetchFn, sharedId, { now: NOW, newId: () => localId });
    if (opened.kind !== "opened") throw new Error("not opened");
    expect(opened.diagram.id).toBe(localId);

    const { sync, follower } = openSharedSession({
      kv,
      link: opened.link,
      fetch: fetchFn,
      localId,
      initial: opened.diagram,
      locked: false,
      visible: () => true,
      loadRemote: vi.fn(),
      note: vi.fn(),
      saveLocal: async () => {},
      saveCopy: async () => true,
      newId: newUuid,
      now: () => NOW,
    });
    follower.diagramChanged({ ...opened.diagram, title: "Site title" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(sync.status()).toBe("shared");
    const stored = await repo.get(sharedId);
    expect(stored?.rev).toBe(2);
    expect(stored?.diagram.title).toBe("Site title");
    expect(stored?.diagram.id).toBe(diagram.id);
  });
});
