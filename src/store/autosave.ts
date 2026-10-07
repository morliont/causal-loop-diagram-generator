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
 * Spec §8 autosave: debounced, and one save at a time, so an older diagram never
 * lands after a newer one. A failed save is retried with the next change.
 */
export function createAutosaver(
  save: (d: Diagram) => Promise<void>,
  onStatus: (status: SaveStatus) => void,
  delay = 500,
): Autosaver {
  let waiting: Diagram | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> = Promise.resolve();
  let inFlight = 0;

  const attempt = async (d: Diagram) => {
    try {
      await save(d);
      // A newer change may be waiting; it reports its own result.
      if (!waiting) onStatus("saved");
    } catch {
      onStatus("failed");
    }
  };

  const run = (): Promise<void> => {
    if (timer) clearTimeout(timer);
    timer = null;
    const d = waiting;
    if (!d) return running;
    waiting = null;
    // When idle the save starts right now, not a tick later: on pagehide a tick is too late.
    const started = inFlight === 0 ? attempt(d) : running.then(() => attempt(d));
    inFlight += 1;
    running = started.finally(() => {
      inFlight -= 1;
    });
    return running;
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
