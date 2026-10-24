import { z } from "zod";
import { loadDiagram } from "@/analysis/load";
import type { Diagram } from "@/model/schema";
import type { KeyValueStore } from "./storage";

/**
 * Browser side of a shared diagram (spec §6): the link between a local diagram and its
 * server copy, and the sync that pushes local edits and picks up newer revisions.
 */

export interface LinkRecord {
  sharedId: string;
  rev: number;
}

const LINK_PREFIX = "shared-link:";
const linkKey = (localId: string) => `${LINK_PREFIX}${localId}`;

const linkSchema = z.object({ sharedId: z.string().min(1), rev: z.number().int().min(1) });

/** The link of a local diagram, or null when it is not shared or the record is damaged. */
export async function readLink(kv: KeyValueStore, localId: string): Promise<LinkRecord | null> {
  const parsed = linkSchema.safeParse(await kv.get(linkKey(localId)));
  return parsed.success ? parsed.data : null;
}

export function writeLink(kv: KeyValueStore, localId: string, link: LinkRecord): Promise<void> {
  return kv.setMany([[linkKey(localId), link]]);
}

export function deleteLink(kv: KeyValueStore, localId: string): Promise<void> {
  return kv.delMany([linkKey(localId)]);
}

/** The local diagram already linked to this shared id, so opening a link twice reuses it. */
export async function findLocalFor(kv: KeyValueStore, sharedId: string): Promise<string | null> {
  for (const key of await kv.keys()) {
    if (typeof key !== "string" || !key.startsWith(LINK_PREFIX)) continue;
    const localId = key.slice(LINK_PREFIX.length);
    if ((await readLink(kv, localId))?.sharedId === sharedId) return localId;
  }
  return null;
}

export type ShareStatus = "shared" | "pushing" | "retrying" | "removed";

export interface SharedSync {
  /** Queues the diagram; sent about 1 s after the last call. */
  push(d: Diagram): void;
  /** Pushes anything pending, then reads the revision; the newer diagram when there is one. */
  check(): Promise<{ newer: Diagram; rev: number } | null>;
  /** Deletes the server copy and the link record. True when it is gone. */
  remove(): Promise<boolean>;
  status(): ShareStatus;
  onStatus(cb: (s: ShareStatus) => void): () => void;
}

const DEBOUNCE_MS = 1000;

const revBody = z.object({ rev: z.number().int().min(1) });
const fullBody = z.object({ rev: z.number().int().min(1), diagram: z.unknown() });

export function createSharedSync(opts: {
  kv: KeyValueStore;
  localId: string;
  link: LinkRecord;
  fetch: typeof fetch;
  /** The server held a newer revision than this one; the caller keeps the person's version. */
  onConflict: (latest: Diagram, mine: Diagram) => void;
  setTimeout?: typeof setTimeout;
  clearTimeout?: typeof clearTimeout;
}): SharedSync {
  const { kv, localId, onConflict } = opts;
  const url = `/api/shared/${encodeURIComponent(opts.link.sharedId)}`;
  let rev = opts.link.rev;
  let status: ShareStatus = "shared";
  let pending: Diagram | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> | null = null;
  let checking: Promise<{ newer: Diagram; rev: number } | null> | null = null;
  const listeners = new Set<(s: ShareStatus) => void>();

  function setStatus(next: ShareStatus) {
    if (next === status) return;
    status = next;
    listeners.forEach((cb) => cb(next));
  }

  /** A function, so a status change during an await is not narrowed away. */
  const isRemoved = () => status === "removed";

  function cancelTimer() {
    if (timer !== null) (opts.clearTimeout ?? globalThis.clearTimeout)(timer);
    timer = null;
  }

  /** A fetch that never throws: a network error is a null response. */
  async function send(path: string, init?: RequestInit): Promise<Response | null> {
    try {
      return await opts.fetch(path, init);
    } catch {
      return null;
    }
  }

  /** Takes the rev in memory first; false when it could not be saved in the link record. */
  async function adopt(newRev: number): Promise<boolean> {
    rev = newRev;
    if (isRemoved()) return true;
    try {
      await writeLink(kv, localId, { sharedId: opts.link.sharedId, rev });
      return true;
    } catch {
      return false;
    }
  }

  async function pushPending() {
    let persisted = true;
    while (pending && !isRemoved()) {
      const sent = pending;
      setStatus("pushing");
      const res = await send(url, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ baseRev: rev, diagram: sent }),
      });
      if (isRemoved()) return;
      if (!res) return setStatus("retrying");
      if (res.status === 200) {
        const body = revBody.safeParse(await res.json().catch(() => null));
        if (!body.success) return setStatus("retrying");
        persisted = (await adopt(body.data.rev)) && persisted;
        // Pushed again meanwhile: the loop sends that one, on the new rev.
        if (pending === sent) pending = null;
      } else if (res.status === 409) {
        const body = fullBody.safeParse(await res.json().catch(() => null));
        const latest = body.success ? loadDiagram(body.data.diagram) : null;
        if (!body.success || !latest?.ok) return setStatus("retrying");
        persisted = (await adopt(body.data.rev)) && persisted;
        if (isRemoved()) return;
        // The person's newest version, which may be newer than the one that was sent.
        const mine = pending ?? sent;
        pending = null;
        cancelTimer();
        try {
          onConflict(latest.value, mine);
        } catch {
          // The caller's problem; the rev is adopted and the push is settled.
        }
      } else if (res.status === 404) {
        pending = null;
        return setStatus("removed");
      } else {
        // 400, 413, 429, 5xx: the next push (maybe smaller) or check tries again.
        return setStatus("retrying");
      }
    }
    if (!isRemoved()) setStatus(persisted ? "shared" : "retrying");
  }

  /** One push loop at a time; a caller during a run waits for it. Never rejects. */
  function flush(): Promise<void> {
    cancelTimer();
    running ??= pushPending()
      .catch(() => setStatus("retrying"))
      .finally(() => {
        running = null;
      });
    return running;
  }

  async function readNewer(): Promise<{ newer: Diagram; rev: number } | null> {
    if (isRemoved()) return null;
    if (pending) {
      await flush();
      if (pending || isRemoved()) return null;
    }
    const head = await send(`${url}?rev`);
    if (!head) return null;
    if (head.status === 404) {
      setStatus("removed");
      return null;
    }
    const headBody = revBody.safeParse(
      head.status === 200 ? await head.json().catch(() => null) : null,
    );
    if (!headBody.success || headBody.data.rev <= rev) return null;
    const full = await send(url);
    if (!full || full.status !== 200) return null;
    const body = fullBody.safeParse(await full.json().catch(() => null));
    const loaded = body.success ? loadDiagram(body.data.diagram) : null;
    if (!body.success || !loaded?.ok) return null;
    // A local edit arrived during the reads: keep the old rev, so its push gets the 409.
    if (pending !== null || running !== null || isRemoved()) return null;
    await adopt(body.data.rev);
    return { newer: loaded.value, rev: body.data.rev };
  }

  return {
    push(d) {
      if (isRemoved()) return;
      pending = d;
      setStatus("pushing");
      cancelTimer();
      timer = (opts.setTimeout ?? globalThis.setTimeout)(() => void flush(), DEBOUNCE_MS);
    },

    check() {
      checking ??= readNewer().finally(() => {
        checking = null;
      });
      return checking;
    },

    async remove() {
      cancelTimer();
      if (running) await running;
      const res = await send(url, { method: "DELETE" });
      if (!res || (res.status !== 204 && res.status !== 404)) {
        if (pending) setStatus("retrying");
        return false;
      }
      cancelTimer();
      pending = null;
      await deleteLink(kv, localId);
      setStatus("removed");
      return true;
    },

    status: () => status,

    onStatus(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}
