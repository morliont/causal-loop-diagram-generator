import { delMany, get, keys, promisifyRequest, setMany, type UseStore } from "idb-keyval";
import { CAPS } from "@/model/caps";
import type { Diagram } from "@/model/schema";
import { newUuid } from "@/model/uuid";
import { readLink, type LinkRecord } from "./sharedLink";
import { importShared } from "./sharedOpen";
import {
  copyTitle,
  deleteSaved,
  listSaved,
  openLatest,
  openSaved,
  saveDiagram,
  type DiagramMeta,
  type KeyValueStore,
} from "./storage";

const DB_NAME = "cld-generator";
const STORE_NAME = "records";

/** Opening a database can hang (e.g. blocked by an old tab); give up after this. */
const OPEN_TIMEOUT_MS = 5000;

function openDatabase(): Promise<IDBDatabase> {
  const request = indexedDB.open(DB_NAME);
  request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
  return Promise.race([
    promisifyRequest(request),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("IndexedDB did not open")), OPEN_TIMEOUT_MS),
    ),
  ]);
}

/**
 * IndexedDB through idb-keyval (spec §8), in a database of its own. The connection is
 * kept open and every write transaction is committed as soon as its requests are made:
 * measured in Chromium, only such a write survives when it is made as the page closes.
 * (idb-keyval's own store waits a tick for its connection, which is too late.) When the
 * browser closes the connection (Safari does), the next call reopens it.
 */
async function browserStore(): Promise<KeyValueStore> {
  let db: IDBDatabase | null = null;
  const connect = async () => {
    const opened = await openDatabase();
    const drop = () => {
      if (db === opened) db = null;
    };
    opened.onclose = drop;
    // Never block a future version of the app from upgrading the database.
    opened.onversionchange = () => {
      drop();
      opened.close();
    };
    db = opened;
    return opened;
  };
  await connect();

  const inTransaction = <T>(
    connection: IDBDatabase,
    mode: IDBTransactionMode,
    callback: (store: IDBObjectStore) => T | PromiseLike<T>,
  ) => {
    const tx = connection.transaction(STORE_NAME, mode);
    const result = callback(tx.objectStore(STORE_NAME));
    // Older browsers lack commit(); their writes still commit, just not as early.
    if (mode === "readwrite") tx.commit?.();
    return result;
  };
  // Only for idb-keyval calls that make all their requests at once (get, keys, setMany,
  // delMany).
  const store: UseStore = async (mode, callback) => {
    const current = db;
    if (current) {
      try {
        return await inTransaction(current, mode, callback);
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "InvalidStateError")) throw error;
        if (db === current) db = null;
      }
    }
    return inTransaction(await connect(), mode, callback);
  };
  return {
    get: (key) => get(key, store),
    setMany: (entries) => setMany(entries, store),
    delMany: (keys) => delMany(keys, store),
    keys: () => keys(store),
  };
}

/** One connection per page, opened on first use; a failed open is tried again next time. */
let shared: Promise<KeyValueStore> | null = null;
const getStore = () =>
  (shared ??= browserStore().catch((error: unknown) => {
    shared = null;
    throw error;
  }));

const claims = new Map<string, { owner: Promise<boolean>; release: () => void }>();

/**
 * Spec §8 tab ownership: only the tab holding the diagram's Web Lock saves it. The lock
 * is held until releaseDiagram (switching to another diagram) or until the tab closes or
 * crashes. Asked once per diagram while held, because React runs effects twice in
 * development. Browsers without Web Locks always own.
 */
function claimDiagram(id: string): Promise<boolean> {
  const known = claims.get(id);
  if (known) return known.owner;
  let release = () => {};
  let released = false;
  const owner = new Promise<boolean>((resolve) => {
    if (!navigator.locks) return resolve(true);
    navigator.locks
      .request(`cld-diagram:${id}`, { ifAvailable: true }, (lock) => {
        resolve(lock !== null && !released);
        // Held until released; a release that came before the lock lets go at once.
        if (!lock || released) return undefined;
        return new Promise<void>((done) => (release = done));
      })
      .catch(() => resolve(true));
  });
  claims.set(id, {
    owner,
    release: () => {
      released = true;
      release();
    },
  });
  return owner;
}

/** Lets another tab own the diagram; call after its last save. */
export function releaseDiagram(id: string): void {
  claims.get(id)?.release();
  claims.delete(id);
}

export interface OpenedWorkspace {
  diagram: Diagram;
  /** Where changes go; null when this browser cannot save. */
  store: KeyValueStore | null;
  /** False when another tab already has this diagram open. */
  owner: boolean;
  /** Saved at once (a first visit's sample); otherwise only once it changes. */
  isNew: boolean;
  /** A blank new diagram: not in storage until its first change. */
  unsaved?: boolean;
  problem?: string;
  /** Set when the diagram is shared (spec §6.1): its server copy and last known revision. */
  link?: LinkRecord;
}

/** The diagram's link record, as a field to spread into an OpenedWorkspace. */
async function linkField(store: KeyValueStore, id: string): Promise<{ link?: LinkRecord }> {
  const link = await readLink(store, id).catch(() => null);
  return link ? { link } : {};
}

export const CANNOT_SAVE = "This browser can't save diagrams, so changes are lost on reload.";
const MISSING = "That diagram could not be opened, so the most recent one is shown instead.";

const LAST_OPEN = "cld:last-open";

/**
 * The diagram to reopen: this tab's (sessionStorage survives a reload but not other
 * tabs), else the one last opened in this browser. A convenience, so it may fail.
 */
export function lastOpenId(): string | undefined {
  try {
    return sessionStorage.getItem(LAST_OPEN) ?? localStorage.getItem(LAST_OPEN) ?? undefined;
  } catch {
    return undefined;
  }
}

/** Remembered only by the tab that owns the diagram, so another tab's view never wins. */
function rememberOpen(id: string, owner: boolean): void {
  try {
    sessionStorage.setItem(LAST_OPEN, id);
    if (owner) localStorage.setItem(LAST_OPEN, id);
  } catch {
    // Private mode or blocked storage: the latest diagram opens instead next time.
  }
}

/**
 * Opens a saved diagram: the one with `id`, or else the latest, or else `makeNew`.
 * `remembered` means `id` came from lastOpenId(), so a missing one (e.g. a new diagram
 * that was never changed) falls back quietly. Never rejects: when storage fails, the
 * new diagram opens without saving and says so.
 */
export async function openWorkspace(
  makeNew: () => Diagram,
  id?: string,
  remembered = false,
): Promise<OpenedWorkspace> {
  let fallback: Diagram | null = null;
  const fresh = () => (fallback ??= makeNew());
  try {
    const store = await getStore();
    const wanted = id ? await openSaved(store, id) : null;
    const opened = wanted
      ? { kind: "saved" as const, diagram: wanted }
      : await openLatest(store, fresh);
    const problem =
      id && !wanted && !remembered ? MISSING : "problem" in opened ? opened.problem : undefined;
    const owner = await claimDiagram(opened.diagram.id);
    rememberOpen(opened.diagram.id, owner);
    return {
      diagram: opened.diagram,
      store,
      owner,
      isNew: opened.kind === "new",
      ...(problem ? { problem } : {}),
      ...(await linkField(store, opened.diagram.id)),
    };
  } catch {
    return { diagram: fresh(), store: null, owner: true, isNew: true, problem: CANNOT_SAVE };
  }
}

/**
 * A saved diagram chosen from the list, or null when it cannot be opened (e.g. its
 * record is damaged). No fallback: the caller keeps the open diagram and says so.
 */
export async function openExisting(id: string): Promise<OpenedWorkspace | null> {
  try {
    const store = await getStore();
    const diagram = await openSaved(store, id);
    if (!diagram) return null;
    const owner = await claimDiagram(id);
    rememberOpen(id, owner);
    return { diagram, store, owner, isNew: false, ...(await linkField(store, id)) };
  } catch {
    return null;
  }
}

/**
 * The diagram behind a /d/{id} link (spec §6.1): the local diagram already linked to it,
 * or a new one made from the server copy. "gone" when the server no longer has it; null
 * when it could not be opened for another reason.
 */
export async function openShared(sharedId: string): Promise<OpenedWorkspace | "gone" | null> {
  try {
    const store = await getStore();
    const result = await importShared(store, (...args) => fetch(...args), sharedId, {
      now: new Date().toISOString(),
      newId: newUuid,
    });
    if (result.kind === "gone") return "gone";
    if (result.kind === "failed") return null;
    if (result.kind === "local") return await openExisting(result.localId);
    const owner = await claimDiagram(result.diagram.id);
    rememberOpen(result.diagram.id, owner);
    return { diagram: result.diagram, store, owner, isNew: false, link: result.link };
  } catch {
    return null;
  }
}

/** A blank diagram; it is saved once something changes, so trying "New" leaves no clutter. */
export async function openBlank(d: Diagram): Promise<OpenedWorkspace> {
  try {
    const store = await getStore();
    const owner = await claimDiagram(d.id);
    rememberOpen(d.id, owner);
    return { diagram: d, store, owner, isNew: false, unsaved: true };
  } catch {
    return { diagram: d, store: null, owner: true, isNew: false, problem: CANNOT_SAVE };
  }
}

/** The saved diagrams, newest first; empty when this browser cannot save. */
export async function savedDiagrams(): Promise<DiagramMeta[]> {
  try {
    return await listSaved(await getStore());
  } catch {
    return [];
  }
}

/**
 * Deletes a saved diagram for good. One that another tab has open is refused, since that
 * tab would save it again. `openHere` means this tab holds it; the caller then switches
 * away (which releases the lock). Returns the removed diagram for Undo, or a message.
 */
export async function deleteDiagram(
  id: string,
  openHere: boolean,
): Promise<{ removed: Diagram | null } | { problem: string }> {
  try {
    const store = await getStore();
    if (!openHere && !(await claimDiagram(id))) {
      releaseDiagram(id);
      return { problem: "That diagram is open in another tab. Close it there first." };
    }
    const removed = await deleteSaved(store, id);
    if (!openHere) releaseDiagram(id);
    return { removed };
  } catch {
    return { problem: "That diagram could not be deleted." };
  }
}

/** Undo for a delete: saves the diagram again, as it was. */
export async function restoreDiagram(d: Diagram): Promise<string | null> {
  try {
    await saveDiagram(await getStore(), d, new Date().toISOString());
    return null;
  } catch {
    return "That diagram could not be restored.";
  }
}

/** Saves a copy titled "<title> (copy)" and returns its id, or null when that fails. */
export async function duplicateDiagram(id: string): Promise<string | null> {
  try {
    const store = await getStore();
    const original = await openSaved(store, id);
    if (!original) return null;
    const now = new Date().toISOString();
    const copy: Diagram = {
      ...original,
      id: newUuid(),
      title: copyTitle(original.title, CAPS.titleLength),
      createdAt: now,
      updatedAt: now,
    };
    await saveDiagram(store, copy, now);
    return copy.id;
  } catch {
    return null;
  }
}
