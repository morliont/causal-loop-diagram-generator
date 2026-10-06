import { CAPS } from "@/model/caps";
import type { Diagram } from "@/model/schema";

/** Spec §5: at most this many undo steps; the oldest are dropped first. */
export const MAX_UNDO = CAPS.undoSteps;

/**
 * Snapshot-based undo history (spec §5). Diagrams are immutable, so each step keeps
 * a reference to a whole diagram. In memory only: a reload starts a fresh history.
 */
export interface History {
  past: Diagram[];
  present: Diagram;
  future: Diagram[];
}

export function startHistory(d: Diagram): History {
  return { past: [], present: d, future: [] };
}

/** Makes `next` the current diagram as one undo step and drops any redo steps. */
export function commit(h: History, next: Diagram): History {
  if (next === h.present) return h;
  return { past: [...h.past, h.present].slice(-MAX_UNDO), present: next, future: [] };
}

export const canUndo = (h: History): boolean => h.past.length > 0;
export const canRedo = (h: History): boolean => h.future.length > 0;

export function undo(h: History): History {
  const previous = h.past.at(-1);
  if (!previous) return h;
  return { past: h.past.slice(0, -1), present: previous, future: [h.present, ...h.future] };
}

export function redo(h: History): History {
  const [next, ...rest] = h.future;
  if (!next) return h;
  return { past: [...h.past, h.present], present: next, future: rest };
}
