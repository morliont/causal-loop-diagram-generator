import type { LoopType } from "./loops";

/**
 * The behavior mode a one-sided loop structure implies. Loop detection already computes and
 * classifies every loop (src/analysis/loops.ts); this only reads those types, so it adds a
 * presentation hint and never a classification of its own.
 */
export type BehaviorMode = "runaway" | "settle";

/**
 * Fixed strings: the editor panel shows them verbatim, the assistant may paraphrase.
 * Deliberately coarse — two modes, no reading of loop count or ratio.
 */
export const RUNAWAY_HINT =
  "All loops are reinforcing — this model runs away unbounded and never settles. Probe for the limiting dynamic (a balancing loop).";

export const SETTLE_HINT =
  "All loops are balancing — this model always settles to equilibrium and nothing compounds. If the story involves growth or accumulation, probe for a reinforcing dynamic.";

const HINTS: Record<BehaviorMode, string> = { runaway: RUNAWAY_HINT, settle: SETTLE_HINT };

/** Runaway when every loop reinforces, settle when every loop balances, else undefined. */
export function behaviorMode(loops: readonly { type: LoopType }[]): BehaviorMode | undefined {
  if (loops.length === 0) return undefined;
  const types = new Set(loops.map((loop) => loop.type));
  if (types.size !== 1) return undefined;
  return types.has("R") ? "runaway" : "settle";
}

/**
 * The hint for the diagram's behavior mode: undefined for a mixed diagram (the normal case),
 * for a diagram with no loops, and when the analysis stopped at a cap and further loops could
 * still change the picture.
 */
export function behaviorHint(
  loops: readonly { type: LoopType }[],
  complete = true,
): string | undefined {
  if (!complete) return undefined;
  const mode = behaviorMode(loops);
  return mode === undefined ? undefined : HINTS[mode];
}
