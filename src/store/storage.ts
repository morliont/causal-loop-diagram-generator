import { z } from "zod";
import { loadDiagram } from "@/analysis/load";
import { parseDiagram } from "@/model/migrations";
import type { Diagram } from "@/model/schema";

/**
 * The part of IndexedDB this module needs (spec §8: idb-keyval). Passed in, so tests
 * can use a Map and the module stays free of browser globals.
 */
export interface KeyValueStore {
  get(key: string): Promise<unknown>;
  /** Writes all entries in one transaction, started and committed straight away. */
  setMany(entries: [string, unknown][]): Promise<void>;
  /** Removes all keys in one transaction. */
  delMany(keys: string[]): Promise<void>;
  keys(): Promise<IDBValidKey[]>;
}

/** A diagram's summary: enough to list diagrams without loading them. */
export interface DiagramMeta {
  id: string;
  title: string;
  /**
   * When it was last saved. Not the diagram's own updatedAt, which undo turns back:
   * the diagram worked on last must still open first.
   */
  updatedAt: string;
}

const DIAGRAM_PREFIX = "diagram:";
const diagramKey = (id: string) => `${DIAGRAM_PREFIX}${id}`;
const metaKey = (id: string) => `meta:${id}`;

const metaSchema = z.object({ id: z.string().min(1), title: z.string(), updatedAt: z.string() });

/**
 * Every saved diagram's summary, plus how many diagrams could not be read. Each
 * diagram has its own summary record, written in the same transaction as the diagram,
 * so a save never reads first (see saveDiagram) and two tabs never overwrite each
 * other's list. A missing or unreadable summary is rebuilt from the diagram.
 */
async function listDiagrams(kv: KeyValueStore): Promise<{ list: DiagramMeta[]; skipped: number }> {
  const list: DiagramMeta[] = [];
  let skipped = 0;
  for (const key of await kv.keys()) {
    if (typeof key !== "string" || !key.startsWith(DIAGRAM_PREFIX)) continue;
    const id = key.slice(DIAGRAM_PREFIX.length);
    const meta = metaSchema.safeParse(await kv.get(metaKey(id)));
    if (meta.success && meta.data.id === id) {
      list.push(meta.data);
      continue;
    }
    const parsed = parseDiagram(await kv.get(key));
    if (parsed.ok && parsed.value.id === id) {
      const { title, updatedAt } = parsed.value;
      list.push({ id, title, updatedAt });
    } else skipped += 1;
  }
  return { list, skipped };
}

/** Newest first; the id breaks ties, so every tab lists (and opens) them the same way. */
const newestFirst = (a: DiagramMeta, b: DiagramMeta) =>
  b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id);

/**
 * Every saved diagram's summary, newest first (the diagram switcher's list). Only the
 * summaries are read, so a diagram whose record is damaged is listed but fails to open.
 */
export async function listSaved(kv: KeyValueStore): Promise<DiagramMeta[]> {
  return (await listDiagrams(kv)).list.sort(newestFirst);
}

/** One saved diagram, or null when it is missing or cannot be read. */
export async function openSaved(kv: KeyValueStore, id: string): Promise<Diagram | null> {
  const loaded = loadDiagram(await kv.get(diagramKey(id)));
  return loaded.ok && loaded.value.id === id ? loaded.value : null;
}

export type Opened =
  | { kind: "saved"; diagram: Diagram; problem?: string }
  | { kind: "new"; diagram: Diagram; problem?: string };

const SKIPPED = "A saved diagram could not be read, so it was left as it is.";

/**
 * Opens the most recently changed diagram that can be read. Unreadable records are
 * skipped, never overwritten (spec §10). When nothing can be opened, `makeNew` gives
 * the diagram to start with; the caller saves it.
 */
export async function openLatest(kv: KeyValueStore, makeNew: () => Diagram): Promise<Opened> {
  const { list, skipped } = await listDiagrams(kv);
  let problem = skipped > 0 ? SKIPPED : undefined;
  for (const meta of list.sort(newestFirst)) {
    const diagram = await openSaved(kv, meta.id);
    if (diagram) return { kind: "saved", diagram, ...(problem ? { problem } : {}) };
    problem = SKIPPED;
  }
  return { kind: "new", diagram: makeNew(), ...(problem ? { problem } : {}) };
}

/**
 * Writes the diagram and its summary in one transaction that starts at once and reads
 * nothing: only then does a save begun as the page closes (spec §8: on pagehide)
 * survive. Measured in Chromium: a write that waits for a read or a later tick is lost.
 */
export function saveDiagram(kv: KeyValueStore, d: Diagram, savedAt: string): Promise<void> {
  const meta: DiagramMeta = { id: d.id, title: d.title, updatedAt: savedAt };
  return kv.setMany([
    [diagramKey(d.id), d],
    [metaKey(d.id), meta],
  ]);
}

/**
 * Removes a diagram and its summary for good and returns what was removed, so the
 * caller can offer Undo (save it again). Null when it was not there.
 */
export async function deleteSaved(kv: KeyValueStore, id: string): Promise<Diagram | null> {
  const removed = await openSaved(kv, id);
  await kv.delMany([diagramKey(id), metaKey(id)]);
  return removed;
}

/** The title with a suffix added, the title shortened so the result stays within `max`. */
export function suffixTitle(title: string, suffix: string, max: number): string {
  const base = title.slice(0, Math.max(0, max - suffix.length)).trimEnd();
  return base ? `${base}${suffix}` : suffix.trim();
}

/** A copy's title: "<title> (copy)", shortened so it stays within the title cap. */
export function copyTitle(title: string, max: number): string {
  const copy = suffixTitle(title, " (copy)", max);
  return copy === "(copy)" ? "Copy" : copy;
}
