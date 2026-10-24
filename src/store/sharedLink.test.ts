import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSampleDiagram } from "@/sample/supportOverload";
import type { Diagram } from "@/model/schema";
import {
  createSharedSync,
  deleteLink,
  findLocalFor,
  readLink,
  writeLink,
  type LinkRecord,
} from "./sharedLink";
import type { KeyValueStore } from "./storage";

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

const base = buildSampleDiagram();
const retitled = (title: string): Diagram => ({ ...base, title });
const SHARED = "abcdefghijklmnopqrstuv";
const LOCAL = "local-1";

type Call = { method: string; url: string; body?: { baseRev: number; diagram: Diagram } };
type Reply = { status: number; body?: unknown } | Error;

/** A fake fetch that answers from a queue and records every request. */
function fakeFetch(replies: Reply[]) {
  const calls: Call[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({
      method: init?.method ?? "GET",
      url,
      body: init?.body ? JSON.parse(init.body as string) : undefined,
    });
    const reply = replies.shift();
    if (!reply) throw new Error("unexpected request");
    if (reply instanceof Error) throw reply;
    return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
      status: reply.status,
    });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const link: LinkRecord = { sharedId: SHARED, rev: 3 };

function setup(replies: Reply[], onConflict = vi.fn()) {
  const { kv } = memoryStore();
  const f = fakeFetch(replies);
  const sync = createSharedSync({ kv, localId: LOCAL, link, fetch: f.impl, onConflict });
  return { kv, sync, onConflict, ...f };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("link records", () => {
  it("writes, reads, finds and deletes a link by local and shared id", async () => {
    const { kv } = memoryStore();
    expect(await readLink(kv, LOCAL)).toBeNull();
    await writeLink(kv, LOCAL, link);
    await writeLink(kv, "other", { sharedId: "zzzzzzzzzzzzzzzzzzzzzz", rev: 1 });
    expect(await readLink(kv, LOCAL)).toEqual(link);
    expect(await findLocalFor(kv, SHARED)).toBe(LOCAL);
    expect(await findLocalFor(kv, "nope")).toBeNull();
    await deleteLink(kv, LOCAL);
    expect(await readLink(kv, LOCAL)).toBeNull();
  });

  it("ignores a damaged link record", async () => {
    const { kv, map } = memoryStore();
    map.set(`shared-link:${LOCAL}`, { sharedId: 5 });
    expect(await readLink(kv, LOCAL)).toBeNull();
    expect(await findLocalFor(kv, SHARED)).toBeNull();
  });
});

describe("push", () => {
  it("sends one PUT for two pushes within a second, with the latest diagram", async () => {
    const { sync, calls, kv } = setup([{ status: 200, body: { rev: 4 } }]);
    sync.push(retitled("one"));
    expect(sync.status()).toBe("pushing");
    await vi.advanceTimersByTimeAsync(500);
    sync.push(retitled("two"));
    await vi.advanceTimersByTimeAsync(999);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "PUT", url: `/api/shared/${SHARED}` });
    expect(calls[0]?.body?.baseRev).toBe(3);
    expect(calls[0]?.body?.diagram.title).toBe("two");
    expect(sync.status()).toBe("shared");
    expect(await readLink(kv, LOCAL)).toEqual({ sharedId: SHARED, rev: 4 });
  });

  it("retries on the next push after a 500 and sends the latest diagram", async () => {
    const { sync, calls } = setup([{ status: 500 }, { status: 200, body: { rev: 4 } }]);
    const seen: string[] = [];
    sync.onStatus((s) => seen.push(s));
    sync.push(retitled("one"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(sync.status()).toBe("retrying");
    sync.push(retitled("two"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(sync.status()).toBe("shared");
    expect(calls).toHaveLength(2);
    expect(calls[1]?.body?.diagram.title).toBe("two");
    expect(seen).toEqual(["pushing", "retrying", "pushing", "shared"]);
  });

  it("is retrying after a network error, and does not retry on its own", async () => {
    const { sync, calls } = setup([new TypeError("offline")]);
    sync.push(base);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sync.status()).toBe("retrying");
    await vi.advanceTimersByTimeAsync(120_000);
    expect(calls).toHaveLength(1);
  });

  it.each([400, 413, 429, 507, 503])("treats %i as retrying", async (status) => {
    const { sync } = setup([{ status }]);
    sync.push(base);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sync.status()).toBe("retrying");
  });

  it("on 409 calls onConflict with the server's and the local diagram and adopts the rev", async () => {
    const server = retitled("server");
    const { sync, onConflict, kv, calls } = setup([
      { status: 409, body: { rev: 7, diagram: server } },
      { status: 200, body: { rev: 8 } },
    ]);
    const mine = retitled("mine");
    sync.push(mine);
    await vi.advanceTimersByTimeAsync(1000);
    expect(onConflict).toHaveBeenCalledTimes(1);
    const [latest, theirs] = onConflict.mock.calls[0]!;
    expect(latest.title).toBe("server");
    expect(theirs.title).toBe("mine");
    expect(sync.status()).toBe("shared");
    expect((await readLink(kv, LOCAL))?.rev).toBe(7);
    sync.push(retitled("after"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls[1]?.body?.baseRev).toBe(7);
  });

  it("goes to removed on 404 and stops sending", async () => {
    const { sync, calls } = setup([{ status: 404 }]);
    sync.push(base);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sync.status()).toBe("removed");
    sync.push(base);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(1);
  });
});

describe("check", () => {
  it("returns null when the rev is unchanged, after one rev-only request", async () => {
    const { sync, calls } = setup([{ status: 200, body: { rev: 3 } }]);
    expect(await sync.check()).toBeNull();
    expect(calls).toEqual([{ method: "GET", url: `/api/shared/${SHARED}?rev`, body: undefined }]);
  });

  it("reads the full diagram when the rev is newer and records the new rev", async () => {
    const server = retitled("from chat");
    const { sync, calls, kv } = setup([
      { status: 200, body: { rev: 5 } },
      { status: 200, body: { rev: 5, diagram: server, writers: ["agent"] } },
    ]);
    const result = await sync.check();
    expect(result?.rev).toBe(5);
    expect(result?.newer.title).toBe("from chat");
    expect(calls[1]?.url).toBe(`/api/shared/${SHARED}`);
    expect((await readLink(kv, LOCAL))?.rev).toBe(5);
  });

  it("returns null when the newer diagram is invalid", async () => {
    const { sync } = setup([
      { status: 200, body: { rev: 5 } },
      { status: 200, body: { rev: 5, diagram: { nope: true }, writers: [] } },
    ]);
    expect(await sync.check()).toBeNull();
  });

  it("goes to removed on 404 and then skips fetching", async () => {
    const { sync, calls } = setup([{ status: 404 }]);
    expect(await sync.check()).toBeNull();
    expect(sync.status()).toBe("removed");
    expect(await sync.check()).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("pushes a pending diagram first; a conflict goes through onConflict", async () => {
    const server = retitled("server");
    const { sync, onConflict, calls } = setup([
      { status: 409, body: { rev: 6, diagram: server } },
      { status: 200, body: { rev: 6 } },
    ]);
    sync.push(retitled("mine"));
    const result = await sync.check();
    expect(onConflict).toHaveBeenCalledTimes(1);
    expect(calls.map((c) => c.method + (c.url.endsWith("?rev") ? "?rev" : ""))).toEqual([
      "PUT",
      "GET?rev",
    ]);
    expect(result).toBeNull();
  });

  it("does not read while a push is still failing", async () => {
    const { sync, calls } = setup([{ status: 500 }]);
    sync.push(base);
    expect(await sync.check()).toBeNull();
    expect(sync.status()).toBe("retrying");
    expect(calls).toHaveLength(1);
  });
});

describe("remove", () => {
  it("deletes on the server and the link record", async () => {
    const { sync, kv, calls } = setup([{ status: 204 }]);
    await writeLink(kv, LOCAL, link);
    expect(await sync.remove()).toBe(true);
    expect(calls[0]?.method).toBe("DELETE");
    expect(sync.status()).toBe("removed");
    expect(await readLink(kv, LOCAL)).toBeNull();
  });

  it("counts 404 as removed and 500 as failure", async () => {
    const a = setup([{ status: 404 }]);
    expect(await a.sync.remove()).toBe(true);
    const b = setup([{ status: 500 }]);
    await writeLink(b.kv, LOCAL, link);
    expect(await b.sync.remove()).toBe(false);
    expect(b.sync.status()).not.toBe("removed");
    expect(await readLink(b.kv, LOCAL)).toEqual(link);
  });

  it("cancels a pending push", async () => {
    const { sync, calls } = setup([{ status: 204 }]);
    sync.push(base);
    await sync.remove();
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls.map((c) => c.method)).toEqual(["DELETE"]);
  });
});
