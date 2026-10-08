import { CAPS } from "@/model/caps";

/** Spec §5: at most this many undo steps; the oldest are dropped first. */
export const MAX_UNDO = CAPS.undoSteps;

/**
 * Snapshot-based undo history (spec §5). Steps are immutable (the editor keeps a whole
 * diagram per step), so each entry is just a reference. In memory only: a reload
 * starts a fresh history.
 */
export interface History<T> {
  past: T[];
  present: T;
  future: T[];
}

export function startHistory<T>(first: T): History<T> {
  return { past: [], present: first, future: [] };
}

/** Makes `next` the current step and drops any redo steps. */
export function commit<T>(h: History<T>, next: T): History<T> {
  if (next === h.present) return h;
  return { past: [...h.past, h.present].slice(-MAX_UNDO), present: next, future: [] };
}

export const canUndo = <T>(h: History<T>): boolean => h.past.length > 0;
export const canRedo = <T>(h: History<T>): boolean => h.future.length > 0;

export function undo<T>(h: History<T>): History<T> {
  const previous = h.past.at(-1);
  if (!previous) return h;
  return { past: h.past.slice(0, -1), present: previous, future: [h.present, ...h.future] };
}

export function redo<T>(h: History<T>): History<T> {
  const [next, ...rest] = h.future;
  if (!next) return h;
  return { past: [...h.past, h.present], present: next, future: rest };
}
