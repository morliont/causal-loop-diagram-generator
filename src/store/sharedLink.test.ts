import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSampleDiagram } from "@/sample/supportOverload";
import type { Diagram } from "@/model/schema";
import {
  createSharedSync,
  deleteLink,
  findLocalFor,
  readLink,
  writeLink,
  writersLabel,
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

  it("on 409 passes the label from the writers since the known rev", async () => {
    const { sync, onConflict } = setup([
      {
        status: 409,
        body: {
          rev: 4,
          diagram: retitled("server"),
          writers: [
            { rev: 3, by: "site" },
            { rev: 4, by: "agent" },
          ],
        },
      },
      { status: 200, body: { rev: 4 } },
    ]);
    sync.push(retitled("mine"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(onConflict.mock.calls[0]![2]).toBe("chat");
  });

  it("on 409 without writers the label is elsewhere", async () => {
    const { sync, onConflict } = setup([
      { status: 409, body: { rev: 4, diagram: retitled("server") } },
      { status: 200, body: { rev: 4 } },
    ]);
    sync.push(retitled("mine"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(onConflict.mock.calls[0]![2]).toBe("elsewhere");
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

describe("writersLabel", () => {
  const w = (rev: number, by: "agent" | "site") => ({ rev, by });
  it("is chat when every newer revision came from the agent", () => {
    expect(writersLabel([w(2, "site"), w(3, "agent"), w(4, "agent")], 2, 4)).toBe("chat");
  });
  it("is elsewhere when a newer revision came from the site", () => {
    expect(writersLabel([w(3, "agent"), w(4, "site")], 2, 4)).toBe("elsewhere");
  });
  it("ignores revisions the browser already knew", () => {
    expect(writersLabel([w(1, "site"), w(2, "site"), w(3, "agent")], 2, 3)).toBe("chat");
  });
  it("is elsewhere when the list is missing, empty, malformed or has a gap", () => {
    expect(writersLabel(undefined, 2, 3)).toBe("elsewhere");
    expect(writersLabel([], 2, 3)).toBe("elsewhere");
    expect(writersLabel([{ rev: 3, by: "robot" }], 2, 3)).toBe("elsewhere");
    expect(writersLabel(["agent"], 2, 3)).toBe("elsewhere");
    expect(writersLabel([w(4, "agent")], 2, 4)).toBe("elsewhere");
  });
});

describe("check", () => {
  it("labels a site-written newer revision as elsewhere", async () => {
    const { sync } = setup([
      { status: 200, body: { rev: 4 } },
      { status: 200, body: { rev: 4, diagram: base, writers: [{ rev: 4, by: "site" }] } },
    ]);
    expect((await sync.check())?.label).toBe("elsewhere");
  });

  it("labels a newer revision without writers as elsewhere", async () => {
    const { sync } = setup([
      { status: 200, body: { rev: 4 } },
      { status: 200, body: { rev: 4, diagram: base } },
    ]);
    expect((await sync.check())?.label).toBe("elsewhere");
  });

  it("returns null when the rev is unchanged, after one rev-only request", async () => {
    const { sync, calls } = setup([{ status: 200, body: { rev: 3 } }]);
    expect(await sync.check()).toBeNull();
    expect(calls).toEqual([{ method: "GET", url: `/api/shared/${SHARED}?rev`, body: undefined }]);
  });

  it("reads the full diagram when the rev is newer and records the new rev", async () => {
    const server = retitled("from chat");
    const { sync, calls, kv } = setup([
      { status: 200, body: { rev: 5 } },
      {
        status: 200,
        body: {
          rev: 5,
          diagram: server,
          writers: [
            { rev: 4, by: "agent" },
            { rev: 5, by: "agent" },
          ],
        },
      },
    ]);
    const result = await sync.check();
    expect(result?.rev).toBe(5);
    expect(result?.label).toBe("chat");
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

describe("diagram id on the wire", () => {
  const SERVER_ID = "99999999-9999-4999-8999-999999999999";
  const withId = { ...link, diagramId: SERVER_ID };

  it("pushes the diagram under the server's id, whatever the local id is", async () => {
    const { kv } = memoryStore();
    const f = fakeFetch([{ status: 200, body: { rev: 4 } }]);
    const sync = createSharedSync({
      kv,
      localId: LOCAL,
      link: withId,
      fetch: f.impl,
      onConflict: vi.fn(),
    });
    expect(base.id).not.toBe(SERVER_ID);
    sync.push(retitled("mine"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(f.calls[0]?.body?.diagram.id).toBe(SERVER_ID);
    expect(await readLink(kv, LOCAL)).toEqual({ ...withId, rev: 4 });
  });

  it("hands onConflict the person's diagram with its own id", async () => {
    const { kv } = memoryStore();
    const f = fakeFetch([{ status: 409, body: { rev: 4, diagram: retitled("s") } }]);
    const onConflict = vi.fn();
    const sync = createSharedSync({ kv, localId: LOCAL, link: withId, fetch: f.impl, onConflict });
    sync.push(retitled("mine"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(onConflict.mock.calls[0]![1].id).toBe(base.id);
  });
});

describe("unpushed marker", () => {
  it("is set in the link record when a push is queued and cleared once the server has it", async () => {
    const { sync, kv } = setup([{ status: 200, body: { rev: 4 } }]);
    sync.push(retitled("mine"));
    await vi.advanceTimersByTimeAsync(0);
    expect((await readLink(kv, LOCAL))?.unpushed).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await readLink(kv, LOCAL)).toEqual({ sharedId: SHARED, rev: 4 });
  });

  it("starts set when the stored link says so, and clears after the next push lands", async () => {
    const { kv } = memoryStore();
    const f = fakeFetch([{ status: 200, body: { rev: 4 } }]);
    const marked: LinkRecord = { ...link, unpushed: true };
    const sync = createSharedSync({
      kv,
      localId: LOCAL,
      link: marked,
      fetch: f.impl,
      onConflict: vi.fn(),
    });
    sync.push(retitled("mine"));
    await vi.advanceTimersByTimeAsync(1000);
    expect((await readLink(kv, LOCAL))?.unpushed).toBeUndefined();
  });

  it("stays set while the push fails", async () => {
    const { sync, kv } = setup([{ status: 500 }]);
    sync.push(base);
    await vi.advanceTimersByTimeAsync(1000);
    expect((await readLink(kv, LOCAL))?.unpushed).toBe(true);
  });

  it("is cleared by a conflict, which saves the person's version elsewhere", async () => {
    const { sync, kv } = setup([{ status: 409, body: { rev: 4, diagram: retitled("s") } }]);
    sync.push(base);
    await vi.advanceTimersByTimeAsync(1000);
    expect((await readLink(kv, LOCAL))?.unpushed).toBeUndefined();
  });
});

describe("check racing a local edit", () => {
  it("returns null and keeps the old rev when an edit arrives while the new rev is written", async () => {
    const { kv } = memoryStore();
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const slow: KeyValueStore = {
      ...kv,
      setMany: async (entries) => {
        await gate;
        return kv.setMany(entries);
      },
    };
    const onConflict = vi.fn();
    const f = fakeFetch([
      { status: 200, body: { rev: 5 } },
      { status: 200, body: { rev: 5, diagram: retitled("chat") } },
      { status: 409, body: { rev: 5, diagram: retitled("chat") } },
    ]);
    const sync = createSharedSync({
      kv: slow,
      localId: LOCAL,
      link,
      fetch: f.impl,
      onConflict,
    });
    const checking = sync.check();
    // Let the reads finish and the link write begin.
    await vi.advanceTimersByTimeAsync(20);
    sync.push(retitled("mine"));
    release();
    expect(await checking).toBeNull();
    // The push goes out on the old rev, so the server's 409 keeps the chat edit safe.
    await sync.check();
    expect(f.calls.find((c) => c.method === "PUT")?.body?.baseRev).toBe(3);
    expect(onConflict).toHaveBeenCalledTimes(1);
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

/** A fetch whose replies are settled by hand, to drive races. */
function manualFetch() {
  const calls: Call[] = [];
  const waiting: ((r: Reply) => void)[] = [];
  const impl = ((url: string, init?: RequestInit) => {
    calls.push({
      method: init?.method ?? "GET",
      url,
      body: init?.body ? JSON.parse(init.body as string) : undefined,
    });
    return new Promise<Response>((resolve, reject) => {
      waiting.push((r) => {
        if (r instanceof Error) return reject(r);
        resolve(
          new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status }),
        );
      });
    });
  }) as unknown as typeof fetch;
  /** Answers the oldest unanswered request. */
  const answer = async (r: Reply) => {
    waiting.shift()?.(r);
    await vi.advanceTimersByTimeAsync(0);
  };
  return { impl, calls, answer };
}

function manualSetup(over: Partial<Parameters<typeof createSharedSync>[0]> = {}) {
  const { kv } = memoryStore();
  const f = manualFetch();
  const onConflict = vi.fn();
  const sync = createSharedSync({ kv, localId: LOCAL, link, fetch: f.impl, onConflict, ...over });
  return { kv, sync, onConflict, ...f };
}

describe("races", () => {
  it("check does not adopt a remote rev while a local edit is pending", async () => {
    const { sync, answer, calls, kv, onConflict } = manualSetup();
    const checking = sync.check();
    await answer({ status: 200, body: { rev: 5 } });
    sync.push(retitled("mine")); // edited while the full read is in flight
    await answer({ status: 200, body: { rev: 5, diagram: retitled("server"), writers: [] } });
    expect(await checking).toBeNull();
    expect((await readLink(kv, LOCAL))?.rev ?? 3).toBe(3);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls[2]?.method).toBe("PUT");
    expect(calls[2]?.body?.baseRev).toBe(3);
    await answer({ status: 409, body: { rev: 5, diagram: retitled("server") } });
    expect(onConflict).toHaveBeenCalledTimes(1);
  });

  it("an edit during the PUT keeps unpushed set until that edit is confirmed", async () => {
    const { sync, answer, kv } = manualSetup();
    sync.push(retitled("A"));
    await vi.advanceTimersByTimeAsync(1000);
    sync.push(retitled("B")); // while A's PUT is in flight
    await answer({ status: 200, body: { rev: 4 } });
    expect(await readLink(kv, LOCAL)).toEqual({ sharedId: SHARED, rev: 4, unpushed: true });
    await answer({ status: 200, body: { rev: 5 } });
    expect(await readLink(kv, LOCAL)).toEqual({ sharedId: SHARED, rev: 5 });
  });

  it("a push during the write that follows a confirmed PUT keeps unpushed set", async () => {
    const { kv } = memoryStore();
    let gate: Promise<void> = Promise.resolve();
    const slow: KeyValueStore = {
      ...kv,
      setMany: async (entries) => {
        await gate;
        return kv.setMany(entries);
      },
    };
    const f = manualFetch();
    const sync = createSharedSync({
      kv: slow,
      localId: LOCAL,
      link,
      fetch: f.impl,
      onConflict: vi.fn(),
    });
    sync.push(retitled("A"));
    await vi.advanceTimersByTimeAsync(1000);
    let release: () => void = () => {};
    gate = new Promise<void>((r) => (release = r));
    await f.answer({ status: 200, body: { rev: 4 } }); // the adopt write now waits
    sync.push(retitled("C"));
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect((await readLink(kv, LOCAL))?.unpushed).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    await f.answer({ status: 200, body: { rev: 5 } });
    expect(await readLink(kv, LOCAL)).toEqual({ sharedId: SHARED, rev: 5 });
  });

  it("a 409 hands onConflict the newest local diagram and drops the newer push", async () => {
    const { sync, answer, calls, onConflict } = manualSetup();
    sync.push(retitled("A"));
    await vi.advanceTimersByTimeAsync(1000);
    sync.push(retitled("B")); // while A's PUT is in flight
    await answer({ status: 409, body: { rev: 6, diagram: retitled("server") } });
    expect(onConflict.mock.calls[0]![1].title).toBe("B");
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toHaveLength(1);
    expect(sync.status()).toBe("shared");
  });

  it("remove waits for a running push before it deletes", async () => {
    const { sync, answer, calls, kv } = manualSetup();
    sync.push(base);
    await vi.advanceTimersByTimeAsync(1000);
    const removing = sync.remove();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls.map((c) => c.method)).toEqual(["PUT"]);
    await answer({ status: 200, body: { rev: 4 } });
    expect(calls.map((c) => c.method)).toEqual(["PUT", "DELETE"]);
    await answer({ status: 204 });
    expect(await removing).toBe(true);
    expect(await readLink(kv, LOCAL)).toBeNull();
    expect(sync.status()).toBe("removed");
  });

  it("a failed remove keeps the pending diagram and is retrying", async () => {
    const { sync, answer, calls } = manualSetup();
    sync.push(retitled("keep"));
    const removing = sync.remove();
    await answer({ status: 500 });
    expect(await removing).toBe(false);
    expect(sync.status()).toBe("retrying");
    const checking = sync.check();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls[1]?.method).toBe("PUT");
    expect(calls[1]?.body?.diagram.title).toBe("keep");
    await answer({ status: 200, body: { rev: 4 } });
    await answer({ status: 200, body: { rev: 4 } });
    await checking;
    expect(sync.status()).toBe("shared");
  });

  it("a failing link write keeps the rev in memory and ends retrying, without throwing", async () => {
    const { kv } = memoryStore();
    kv.setMany = async () => {
      throw new Error("quota");
    };
    const f = fakeFetch([
      { status: 200, body: { rev: 4 } },
      { status: 200, body: { rev: 5 } },
    ]);
    const sync = createSharedSync({
      kv,
      localId: LOCAL,
      link,
      fetch: f.impl,
      onConflict: vi.fn(),
    });
    sync.push(base);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sync.status()).toBe("retrying");
    sync.push(base);
    await vi.advanceTimersByTimeAsync(1000);
    expect(f.calls[1]?.body?.baseRev).toBe(4);
  });

  it("a throwing onConflict is contained and the rev is still adopted", async () => {
    const { kv } = memoryStore();
    const f = fakeFetch([{ status: 409, body: { rev: 7, diagram: retitled("server") } }]);
    const sync = createSharedSync({
      kv,
      localId: LOCAL,
      link,
      fetch: f.impl,
      onConflict: () => {
        throw new Error("boom");
      },
    });
    sync.push(base);
    await vi.advanceTimersByTimeAsync(1000);
    expect((await readLink(kv, LOCAL))?.rev).toBe(7);
    expect(sync.status()).toBe("shared");
  });

  it("uses the injected clearTimeout", async () => {
    const set = vi.fn(() => 1 as unknown as ReturnType<typeof setTimeout>);
    const clear = vi.fn();
    const { sync } = manualSetup({
      setTimeout: set as unknown as typeof setTimeout,
      clearTimeout: clear as unknown as typeof clearTimeout,
    });
    sync.push(base);
    sync.push(base);
    expect(set).toHaveBeenCalledTimes(2);
    expect(clear).toHaveBeenCalledWith(1);
  });

  it("concurrent checks share one request", async () => {
    const { sync, answer, calls } = manualSetup();
    const a = sync.check();
    const b = sync.check();
    await answer({ status: 200, body: { rev: 3 } });
    expect(await a).toBeNull();
    expect(await b).toBeNull();
    expect(calls).toHaveLength(1);
  });
});
