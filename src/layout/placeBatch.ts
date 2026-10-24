import type { ApplyResult } from "@/commands/apply";
import type { Diagram } from "@/model/schema";
import { placeNew } from "./place";
import { tidyDiagram } from "./tidy";

/**
 * Spec §7 placement: the AI never positions variables, so its new ones are placed
 * after the batch, in the same undo step. A first draft (every variable is new, also
 * when the batch replaced the whole diagram) gets a full Tidy up; later batches place
 * only the new variables. The caller decides whether the batch came from the AI.
 */
export function placeBatch(result: ApplyResult): Diagram {
  const added = result.summary.variables.added;
  if (added.length === 0) return result.diagram;
  if (added.length === Object.keys(result.diagram.variables).length)
    return tidyDiagram(result.diagram, result.analysis);
  return placeNew(result.diagram, added);
}
