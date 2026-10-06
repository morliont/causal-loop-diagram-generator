import { CAPS } from "@/model/caps";
import type { Diagram } from "@/model/schema";
import type { Loop, LoopAnalysis } from "./loops";

export interface LabelledLoop extends Loop {
  /** e.g. "R2"; empty only if numberLoops has not been run. */
  label: string;
  name?: string;
}

/**
 * Assigns each enumerated loop a number for its current type if it has none yet.
 * Numbers come from the per-type counters and are never reused. Entries of loops
 * that no longer exist are kept (so a re-formed loop regains its numbers and name)
 * until the entry cap is exceeded; then the oldest orphaned entries are removed.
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
    const entry = loops[loop.key] ?? { numbers: {} };
    if (entry.numbers[loop.type] === undefined) {
      const counter = loop.type === "R" ? "nextR" : "nextB";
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
    const entry = d.loops[loop.key];
    const number = entry?.numbers[loop.type];
    return {
      ...loop,
      label: number === undefined ? "" : `${loop.type}${number}`,
      ...(entry?.name ? { name: entry.name } : {}),
    };
  });
}
