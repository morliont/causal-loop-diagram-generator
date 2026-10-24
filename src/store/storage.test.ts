import { describe, expect, it } from "vitest";
import { applyBatch } from "@/commands/apply";
import { buildSampleDiagram } from "@/sample/supportOverload";
import {
  copyTitle,
  suffixTitle,
  deleteSaved,
  listSaved,
  openLatest,
  openSaved,
  saveDiagram,
  type KeyValueStore,
} from "./storage";

/** idb-keyval stores structured clones; a Map with copies behaves the same here. */
function memoryStore(initial: Record<string, unknown> = {}) {
  const map = new Map<string, unknown>(Object.entries(initial));
  const kv: KeyValueStore = {
    get: async (k) => structuredClone(map.get(k)),
    setMany: async (entries) => entries.forEach(([k, v]) => map.set(k, structuredClone(v))),
    delMany: async (keys) => keys.forEach((k) => map.delete(k)),
    keys: async () => [...map.keys()],
  };
  return { kv, map };
}

const sample = buildSampleDiagram();
/** Diagram ids are UUIDs; one per letter keeps the tests readable. */
const ids = {
  a: "00000000-0000-4000-8000-00000000000a",
  b: "00000000-0000-4000-8000-00000000000b",
  bad: "00000000-0000-4000-8000-0000000000ba",
  new: "00000000-0000-4000-8000-0000000000ee",
  old: "00000000-0000-4000-8000-0000000000dd",
} as const;
const withId = (id: keyof typeof ids, updatedAt = sample.updatedAt) => ({
  ...sample,
  id: ids[id],
  updatedAt,
});
const fresh = () => withId("new");
const T = "2026-10-07T09:00:00.000Z";

describe("openLatest", () => {
  it("starts a new diagram when nothing is saved", async () => {
    const { kv } = memoryStore();
    expect(await openLatest(kv, fresh)).toEqual({ kind: "new", diagram: fresh() });
  });

  it("opens what was saved, unchanged", async () => {
    const { kv } = memoryStore();
    const renamed = applyBatch(sample, [{ op: "setTitle", title: "Mine" }], {
      source: "user",
      now: "2026-10-07T10:00:00.000Z",
    }).diagram;
    await saveDiagram(kv, renamed, "2026-10-07T12:00:00.000Z");
    expect(await openLatest(kv, fresh)).toEqual({ kind: "saved", diagram: renamed });
  });

  it("opens the most recently changed diagram", async () => {
    const { kv } = memoryStore();
    await saveDiagram(kv, withId("b"), "2026-10-07T10:00:00.000Z");
    await saveDiagram(kv, withId("a"), "2026-10-05T10:00:00.000Z");
    expect((await openLatest(kv, fresh)).diagram.id).toBe(ids.b);
  });

  it("skips an unreadable diagram, says so, and leaves it as it is", async () => {
    const { kv, map } = memoryStore();
    await saveDiagram(kv, withId("old"), "2026-10-01T10:00:00.000Z");
    await saveDiagram(kv, withId("bad"), "2026-10-07T10:00:00.000Z");
    map.set(`diagram:${ids.bad}`, { schemaVersion: 1, nonsense: true });
    const opened = await openLatest(kv, fresh);
    expect(opened.diagram.id).toBe(ids.old);
    expect(opened.problem).toMatch(/could not be read/);
    expect(map.get(`diagram:${ids.bad}`)).toEqual({ schemaVersion: 1, nonsense: true });
  });

  it("starts a new diagram when the only one is unreadable", async () => {
    const { kv, map } = memoryStore();
    await saveDiagram(kv, withId("bad"), T);
    map.set(`diagram:${ids.bad}`, "garbage");
    const opened = await openLatest(kv, fresh);
    expect(opened.kind).toBe("new");
    expect(opened.problem).toMatch(/could not be read/);
  });

  it("rebuilds a missing or unreadable summary from the diagram", async () => {
    const { kv, map } = memoryStore();
    await saveDiagram(kv, withId("a"), T);
    map.set(`meta:${ids.a}`, "garbage");
    expect((await openLatest(kv, fresh)).diagram.id).toBe(ids.a);
    map.delete(`meta:${ids.a}`);
    expect(await openLatest(kv, fresh)).toEqual({ kind: "saved", diagram: withId("a") });
  });
});

describe("saveDiagram", () => {
  it("writes the diagram and its summary together", async () => {
    const { kv, map } = memoryStore();
    const renamed = { ...withId("a", "2026-10-07T12:00:00.000Z"), title: "Renamed" };
    await saveDiagram(kv, renamed, "2026-10-07T12:00:00.000Z");
    expect(map.get(`diagram:${ids.a}`)).toEqual(renamed);
    expect(map.get(`meta:${ids.a}`)).toEqual({
      id: ids.a,
      title: "Renamed",
      updatedAt: "2026-10-07T12:00:00.000Z",
    });
  });

  it("writes everything in a single call, without reading first", async () => {
    const { kv } = memoryStore();
    const calls: string[] = [];
    const spy: KeyValueStore = {
      get: (k) => (calls.push("get"), kv.get(k)),
      setMany: (e) => (calls.push("setMany"), kv.setMany(e)),
      delMany: (k) => (calls.push("delMany"), kv.delMany(k)),
      keys: () => (calls.push("keys"), kv.keys()),
    };
    void saveDiagram(spy, withId("a"), T);
    expect(calls).toEqual(["setMany"]);
  });
});

describe("listSaved and openSaved", () => {
  it("lists diagrams newest first and opens one by id", async () => {
    const { kv, map } = memoryStore();
    await saveDiagram(kv, withId("a"), "2026-10-05T10:00:00.000Z");
    await saveDiagram(kv, withId("b"), "2026-10-07T10:00:00.000Z");
    await saveDiagram(kv, withId("bad"), "2026-10-08T10:00:00.000Z");
    map.set(`diagram:${ids.bad}`, "garbage");
    // The list reads only the summaries; a damaged diagram shows up and fails to open.
    expect((await listSaved(kv)).map((m) => m.id)).toEqual([ids.bad, ids.b, ids.a]);
    expect(await openSaved(kv, ids.a)).toEqual(withId("a"));
    expect(await openSaved(kv, ids.bad)).toBeNull();
    expect(await openSaved(kv, ids.new)).toBeNull();
  });
});

describe("deleteSaved and copyTitle", () => {
  it("removes a diagram and its summary and returns it for Undo", async () => {
    const { kv, map } = memoryStore();
    await saveDiagram(kv, withId("a"), T);
    await saveDiagram(kv, withId("b"), T);
    expect(await deleteSaved(kv, ids.a)).toEqual(withId("a"));
    expect(map.has(`diagram:${ids.a}`) || map.has(`meta:${ids.a}`)).toBe(false);
    expect((await listSaved(kv)).map((m) => m.id)).toEqual([ids.b]);
    expect(await deleteSaved(kv, ids.a)).toBeNull();
  });

  it("titles a copy within the cap", () => {
    expect(copyTitle("Support overload", 80)).toBe("Support overload (copy)");
    expect(copyTitle("x".repeat(80), 80)).toHaveLength(80);
  });

  it("adds any suffix within the cap", () => {
    expect(suffixTitle("Support", " (your version)", 80)).toBe("Support (your version)");
    const long = suffixTitle("x".repeat(80), " (your version)", 80);
    expect(long).toHaveLength(80);
    expect(long.endsWith(" (your version)")).toBe(true);
  });
});
