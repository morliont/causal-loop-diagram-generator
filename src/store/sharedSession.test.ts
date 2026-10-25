import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Diagram } from "@/model/schema";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { openSharedSession } from "./sharedSession";
import type { KeyValueStore } from "./storage";

const LOCAL = "22222222-2222-4222-8222-222222222222";
const base: Diagram = { ...buildSampleDiagram(), id: LOCAL };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("openSharedSession", () => {
  it("a 409 after the editor was disposed still stores the server version and the copy", async () => {
    const map = new Map<string, unknown>();
    const kv: KeyValueStore = {
      get: async (k) => map.get(k),
      setMany: async (e) => e.forEach(([k, v]) => map.set(k, v)),
      delMany: async (ks) => ks.forEach((k) => map.delete(k)),
      keys: async () => [...map.keys()],
    };
    const fetchFn = (async () =>
      new Response(
        JSON.stringify({
          rev: 4,
          diagram: { ...buildSampleDiagram(), title: "From chat" },
          writers: [{ rev: 4, by: "agent" }],
        }),
        { status: 409 },
      )) as unknown as typeof fetch;
    const saveLocal = vi.fn(async () => {});
    const saveCopy = vi.fn(async () => true);
    const loadRemote = vi.fn();
    const { sync, follower } = openSharedSession({
      kv,
      link: { sharedId: "abcdefghijklmnopqrstuv", rev: 3 },
      fetch: fetchFn,
      localId: LOCAL,
      initial: base,
      locked: false,
      visible: () => true,
      loadRemote,
      note: vi.fn(),
      saveLocal,
      saveCopy,
      newId: () => "44444444-4444-4444-8444-444444444444",
      now: () => "2026-10-24T10:00:00.000Z",
    });
    follower.diagramChanged({ ...base, title: "Mine" });
    follower.dispose();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sync.status()).toBe("shared");
    expect(loadRemote).not.toHaveBeenCalled();
    expect(saveLocal).toHaveBeenCalledWith(
      expect.objectContaining({ id: LOCAL, title: "From chat" }),
    );
    expect(saveCopy).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Mine (your version)" }),
    );
  });
});
