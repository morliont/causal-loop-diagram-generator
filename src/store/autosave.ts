import type { Diagram } from "@/model/schema";

export type SaveStatus = "saved" | "saving" | "failed";

export interface Autosaver {
  /** Saves `d` once no newer change has arrived for `delay` ms. */
  schedule(d: Diagram): void;
  /** Saves a waiting change now (spec §8: on pagehide). */
  flush(): Promise<void>;
  /** Stops the timer; a waiting change is dropped. */
  dispose(): void;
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
  let last: Promise<void> = Promise.resolve();

  const run = (): Promise<void> => {
    if (timer) clearTimeout(timer);
    timer = null;
    const d = waiting;
    if (!d) return last;
    waiting = null;
    const seq = ++newest;
    const attempt = async () => {
      try {
        await save(d);
        if (seq === newest && !waiting) onStatus("saved");
      } catch {
        if (seq !== newest) return;
        waiting ??= d;
        onStatus("failed");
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
      timer = setTimeout(() => void run(), delay);
    },
    flush: run,
    dispose() {
      if (timer) clearTimeout(timer);
      timer = null;
      waiting = null;
    },
  };
}
