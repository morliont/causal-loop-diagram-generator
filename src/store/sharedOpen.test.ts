import { describe, expect, it } from "vitest";
import type { Diagram } from "@/model/schema";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { readLink, writeLink } from "./sharedLink";
import {
  conflictCopy,
  importShared,
  SHARE_STATUS_TEXT,
  shareHost,
  shareLink,
  sharePopoverText,
} from "./sharedOpen";
import { openSaved, type KeyValueStore } from "./storage";

function memoryStore() {
  const map = new Map<string, unknown>();
  const kv: KeyValueStore = {
    get: async (k) => structuredClone(map.get(k)),
    setMany: async (entries) => entries.forEach(([k, v]) => map.set(k, structuredClone(v))),
    delMany: async (keys) => keys.forEach((k) => map.delete(k)),
    keys: async () => [...map.keys()],
  };
  return { kv, map };
}

const L1 = "22222222-2222-4222-8222-222222222222";
const L2 = "33333333-3333-4333-8333-333333333333";
const C1 = "44444444-4444-4444-8444-444444444444";
const SHARED = "abcdefghijklmnopqrstuv";
const NOW = "2026-10-24T10:00:00.000Z";
const server: Diagram = {
  ...buildSampleDiagram(),
  id: "11111111-1111-4111-8111-111111111111",
  title: "From chat",
};

const reply = (status: number, body?: unknown) =>
  (async () =>
    new Response(body === undefined ? null : JSON.stringify(body), { status })) as typeof fetch;

describe("importShared", () => {
  it("saves the server diagram as a new local diagram and writes the link record", async () => {
    const { kv } = memoryStore();
    const r = await importShared(kv, reply(200, { rev: 4, diagram: server, writers: [] }), SHARED, {
      now: NOW,
      newId: () => L1,
    });
    expect(r).toMatchObject({
      kind: "opened",
      link: { sharedId: SHARED, rev: 4, diagramId: server.id },
    });
    const saved = await openSaved(kv, L1);
    expect(saved?.title).toBe("From chat");
    expect(await readLink(kv, L1)).toEqual({ sharedId: SHARED, rev: 4, diagramId: server.id });
  });

  it("reopens the local diagram that is already linked, without fetching", async () => {
    const { kv } = memoryStore();
    await importShared(kv, reply(200, { rev: 4, diagram: server, writers: [] }), SHARED, {
      now: NOW,
      newId: () => L1,
    });
    const never = (async () => {
      throw new Error("fetched");
    }) as typeof fetch;
    const r = await importShared(kv, never, SHARED, { now: NOW, newId: () => L2 });
    expect(r).toEqual({ kind: "local", localId: L1 });
  });

  it("shares one in-flight import per shared id (a double effect makes one diagram)", async () => {
    const { kv, map } = memoryStore();
    let calls = 0;
    const slow = (async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 10));
      return new Response(JSON.stringify({ rev: 4, diagram: server, writers: [] }), {
        status: 200,
      });
    }) as typeof fetch;
    let n = 0;
    const ids = [L1, L2];
    const opts = { now: NOW, newId: () => ids[n++]! };
    const [a, b] = await Promise.all([
      importShared(kv, slow, SHARED, opts),
      importShared(kv, slow, SHARED, opts),
    ]);
    expect(calls).toBe(1);
    expect(a).toEqual(b);
    expect([...map.keys()].filter((k) => k.startsWith("diagram:"))).toHaveLength(1);
  });

  it("drops a link record whose diagram cannot be opened and imports afresh", async () => {
    const { kv } = memoryStore();
    await writeLink(kv, "broken", { sharedId: SHARED, rev: 2 });
    const r = await importShared(kv, reply(200, { rev: 4, diagram: server, writers: [] }), SHARED, {
      now: NOW,
      newId: () => L1,
    });
    expect(r.kind).toBe("opened");
    expect(await readLink(kv, "broken")).toBeNull();
  });

  it("reports gone on 404, failed on other errors, bad bodies and network errors", async () => {
    const opts = { now: NOW, newId: () => "x" };
    expect((await importShared(memoryStore().kv, reply(404), SHARED, opts)).kind).toBe("gone");
    expect((await importShared(memoryStore().kv, reply(500), SHARED, opts)).kind).toBe("failed");
    const bad = reply(200, { rev: 1, diagram: { nope: true } });
    expect((await importShared(memoryStore().kv, bad, SHARED, opts)).kind).toBe("failed");
    const down = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    expect((await importShared(memoryStore().kv, down, SHARED, opts)).kind).toBe("failed");
  });
});

describe("conflictCopy", () => {
  it("is a new diagram titled '(your version)' within the cap", () => {
    const mine = { ...buildSampleDiagram(), title: "x".repeat(80) };
    const copy = conflictCopy(mine, NOW, C1);
    expect(copy.id).toBe(C1);
    expect(copy.title).toHaveLength(80);
    expect(copy.title.endsWith(" (your version)")).toBe(true);
    expect(copy.createdAt).toBe(NOW);
    expect(copy.variables).toEqual(mine.variables);
  });
});

describe("share copy", () => {
  it("builds the link and host from the origin", () => {
    expect(shareLink("https://loops.example.com", SHARED)).toBe(
      `https://loops.example.com/d/${SHARED}`,
    );
    expect(shareHost("https://loops.example.com")).toBe("loops.example.com");
    expect(shareHost("http://localhost:3000")).toBe("localhost:3000");
  });

  it("puts the host into the spec copy", () => {
    expect(sharePopoverText("loops.example.com")).toBe(
      "Stored on loops.example.com so your chat can see your edits. Anyone with the link can view and edit it. Removed 90 days after last use.",
    );
  });

  it("has a text for every status", () => {
    expect(SHARE_STATUS_TEXT).toEqual({
      shared: "Saved · shared",
      pushing: "Saving…",
      retrying: "Not shared yet · retrying",
      removed: "No longer on the server",
    });
  });
});
