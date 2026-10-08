import type { Diagram } from "@/model/schema";

export type SaveStatus = "saved" | "saving" | "failed";

export interface Autosaver {
  /** Saves `d` once no newer change has arrived for `delay` ms. */
  schedule(d: Diagram): void;
  /**
   * Saves a waiting change now (spec §8: on pagehide). Resolves true when the newest
   * change is saved, false when its save failed (it then waits to be retried).
   */
  flush(): Promise<boolean>;
  /** Stops the timer; a waiting change is dropped. */
  dispose(): void;
  /**
   * Holds every save (changes keep waiting, flushes do nothing) until the returned
   * function is called; then a waiting change is saved after the usual pause. Used while
   * deleting the open diagram, which must not be written again.
   */
  pause(): () => void;
}

/**
 * Spec §8 autosave: debounced, and every save starts at once, even while an older one
 * is still running: a save begun as the page closes is lost if it waits. IndexedDB runs
 * write transactions in the order they start, so an older diagram never lands after a
 * newer one; only the newest save reports its result. A failed save waits to be
 * retried by the next flush or change.
 */
export function createAutosaver(
  save: (d: Diagram) => Promise<void>,
  onStatus: (status: SaveStatus) => void,
  delay = 500,
): Autosaver {
  let waiting: Diagram | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let newest = 0;
  let last: Promise<boolean> = Promise.resolve(true);
  let paused = false;

  const run = (): Promise<boolean> => {
    if (timer) clearTimeout(timer);
    timer = null;
    const d = waiting;
    if (!d || paused) return last;
    waiting = null;
    const seq = ++newest;
    const attempt = async (): Promise<boolean> => {
      try {
        await save(d);
        if (seq === newest && !waiting) onStatus("saved");
        return true;
      } catch {
        if (seq !== newest) return true;
        waiting ??= d;
        onStatus("failed");
        return false;
      }
    };
    last = attempt();
    return last;
  };

  return {
    schedule(d) {
      waiting = d;
      onStatus("saving");
      if (timer) clearTimeout(timer);
      if (!paused) timer = setTimeout(() => void run(), delay);
    },
    flush: run,
    pause() {
      paused = true;
      if (timer) clearTimeout(timer);
      timer = null;
      return () => {
        paused = false;
        if (waiting) timer = setTimeout(() => void run(), delay);
      };
    },
    dispose() {
      if (timer) clearTimeout(timer);
      timer = null;
      waiting = null;
    },
  };
}
