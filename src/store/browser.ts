import { get, keys, promisifyRequest, setMany, type UseStore } from "idb-keyval";
import type { Diagram } from "@/model/schema";
import { openLatest, type KeyValueStore } from "./storage";

const DB_NAME = "cld-generator";
const STORE_NAME = "records";

/**
 * IndexedDB through idb-keyval (spec §8), in a database of its own. The connection is
 * kept open and every write transaction is committed as soon as its requests are made:
 * measured in Chromium, only such a write survives when it is made as the page closes.
 * (idb-keyval's own store waits a tick for its connection, which is too late.)
 */
async function browserStore(): Promise<KeyValueStore> {
  const request = indexedDB.open(DB_NAME);
  request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
  const db = await promisifyRequest(request);
  // Never block a future version of the app from upgrading the database.
  db.onversionchange = () => db.close();
  // Only for idb-keyval calls that make all their requests at once (get, keys, setMany).
  const store: UseStore = (mode, callback) => {
    try {
      const tx = db.transaction(STORE_NAME, mode);
      const result = callback(tx.objectStore(STORE_NAME));
      if (mode === "readwrite") tx.commit();
      return Promise.resolve(result);
    } catch (error) {
      return Promise.reject(error);
    }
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

/** Opens the latest saved diagram, or `makeNew` when there is none or storage is unavailable. */
export async function openWorkspace(makeNew: () => Diagram): Promise<OpenedWorkspace> {
  let store: KeyValueStore;
  let opened: Awaited<ReturnType<typeof openLatest>>;
  try {
    store = await browserStore();
    opened = await openLatest(store, makeNew);
  } catch {
    return { diagram: makeNew(), store: null, owner: true, isNew: true, problem: CANNOT_SAVE };
  }
  return {
    diagram: opened.diagram,
    store,
    owner: await claimDiagram(opened.diagram.id),
    isNew: opened.kind === "new",
    ...(opened.problem ? { problem: opened.problem } : {}),
  };
}
