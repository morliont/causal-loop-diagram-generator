import { get, keys, promisifyRequest, setMany, type UseStore } from "idb-keyval";
import type { Diagram } from "@/model/schema";
import { openLatest, type KeyValueStore } from "./storage";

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
  // Only for idb-keyval calls that make all their requests at once (get, keys, setMany).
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
    keys: () => keys(store),
  };
}

const claims = new Map<string, Promise<boolean>>();

/**
 * Spec §8 tab ownership: only the tab holding the diagram's Web Lock saves it. The lock
 * is held until the tab closes or crashes. Asked once per diagram per page, because
 * React runs effects twice in development. Browsers without Web Locks always own.
 */
function claimDiagram(id: string): Promise<boolean> {
  const known = claims.get(id);
  if (known) return known;
  const claim = new Promise<boolean>((resolve) => {
    if (!navigator.locks) return resolve(true);
    navigator.locks
      .request(`cld-diagram:${id}`, { ifAvailable: true }, (lock) => {
        resolve(lock !== null);
        return lock ? new Promise<never>(() => {}) : undefined;
      })
      .catch(() => resolve(true));
  });
  claims.set(id, claim);
  return claim;
}

export interface OpenedWorkspace {
  diagram: Diagram;
  /** Where changes go; null when this browser cannot save. */
  store: KeyValueStore | null;
  /** False when another tab already has this diagram open. */
  owner: boolean;
  /** A new diagram that still needs its first save. */
  isNew: boolean;
  problem?: string;
}

export const CANNOT_SAVE = "This browser can't save diagrams, so changes are lost on reload.";

/**
 * Opens the latest saved diagram, or a new one when there is none. Never rejects: when
 * storage fails, the new diagram opens without saving and says so.
 */
export async function openWorkspace(makeNew: () => Diagram): Promise<OpenedWorkspace> {
  let fallback: Diagram | null = null;
  const fresh = () => (fallback ??= makeNew());
  try {
    const store = await browserStore();
    const opened = await openLatest(store, fresh);
    return {
      diagram: opened.diagram,
      store,
      owner: await claimDiagram(opened.diagram.id),
      isNew: opened.kind === "new",
      ...(opened.problem ? { problem: opened.problem } : {}),
    };
  } catch {
    return { diagram: fresh(), store: null, owner: true, isNew: true, problem: CANNOT_SAVE };
  }
}
