import { CAPS } from "@/model/caps";
import { getOwn } from "@/model/records";
import type { Diagram } from "@/model/schema";
import type { Loop, LoopAnalysis } from "./loops";

export interface LabelledLoop extends Loop {
  /** e.g. "R2"; empty only if numberLoops has not been run. */
  label: string;
  name?: string;
  /** The loop's story, present only if it was written for the loop's current type. */
  description?: string;
}

/**
 * Assigns each enumerated loop a number for its current type if it has none yet.
 * Numbers come from the per-type counters and are never reused. Entries of loops
 * that no longer exist are kept (so a re-formed loop regains its numbers and name)
 * until the entry cap is exceeded; then the oldest orphaned entries are removed.
 * "Oldest" means oldest-created: entries are pruned in insertion order of `d.loops`.
 * A loop that is not in `analysis` counts as orphaned, including a loop that exists
 * but lies beyond the analysis cap (e.g. one named by variable list).
 */
export function numberLoops(
  d: Diagram,
  analysis: LoopAnalysis,
  maxEntries: number = CAPS.loopEntries,
): Diagram {
  const loops = { ...d.loops };
  const counters = { ...d.counters };
  const current = new Set<string>();

  for (const loop of analysis.loops) {
    current.add(loop.key);
    const entry = getOwn(loops, loop.key) ?? { numbers: {} };
    const counter = loop.type === "R" ? "nextR" : "nextB";
    if (entry.numbers[loop.type] === undefined && counters[counter] < CAPS.maxCounter) {
      loops[loop.key] = { ...entry, numbers: { ...entry.numbers, [loop.type]: counters[counter] } };
      counters[counter] += 1;
    }
  }

  let excess = Object.keys(loops).length - maxEntries;
  for (const key of Object.keys(loops)) {
    if (excess <= 0) break;
    if (!current.has(key)) {
      delete loops[key];
      excess -= 1;
    }
  }

  return { ...d, loops, counters };
}

export function labelLoops(d: Diagram, analysis: LoopAnalysis): LabelledLoop[] {
  return analysis.loops.map((loop) => {
    const entry = getOwn(d.loops, loop.key);
    const number = entry?.numbers[loop.type];
    return {
      ...loop,
      label: number === undefined ? "" : `${loop.type}${number}`,
      ...(entry?.name ? { name: entry.name } : {}),
      ...(entry?.description?.type === loop.type ? { description: entry.description.text } : {}),
    };
  });
}
