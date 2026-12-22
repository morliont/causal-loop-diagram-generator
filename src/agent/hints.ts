import { behaviorHint } from "@/analysis/behavior";
import type { LabelledLoop } from "@/analysis/numbering";
import { compareIds } from "@/model/ids";
import type { Diagram } from "@/model/schema";

/** Past these sizes a diagram stops being readable; the model is asked to check with the person. */
export const LOOP_LIMIT = 6;
export const VARIABLE_LIMIT = 15;

/** At most this many ids are listed in one hint, so a hint stays one short line. */
const MAX_LISTED = 5;

const list = (items: string[]) =>
  items.length <= MAX_LISTED
    ? items.join(", ")
    : `${items.slice(0, MAX_LISTED).join(", ")} and ${items.length - MAX_LISTED} more`;

/**
 * Short next-step hints for the model, from the diagram as it is now. They land in the
 * tool response, where the model decides what to do next, rather than only in the
 * instructions it read at the start. Content-free: labels and ids only, never names.
 */
export function diagramHints(d: Diagram, loops: LabelledLoop[], loopsComplete = true): string[] {
  const hints: string[] = [];
  // First: when the structure itself is one-sided, the behavior mode outranks tidying hints.
  const behavior = behaviorHint(loops, loopsComplete);
  if (behavior !== undefined) hints.push(behavior);
  const variables = Object.keys(d.variables).length;
  if (loops.length > LOOP_LIMIT || variables > VARIABLE_LIMIT) {
    hints.push(
      `This diagram has ${loops.length} loops and ${variables} variables, more than most people can read. Before adding more, ask the person whether to simplify it (merge variables that say the same thing, drop side loops) or split it into a second diagram.`,
    );
  }
  const unnamed = loops.filter((l) => !l.name && l.label).map((l) => l.label);
  if (unnamed.length > 0) {
    hints.push(
      `Loops without a name: ${list(unnamed)}. Name each with updateLoop and a one-sentence story.`,
    );
  }
  const linked = new Set(Object.values(d.links).flatMap((l) => [l.from, l.to]));
  const loose = Object.keys(d.variables)
    .filter((id) => !linked.has(id))
    .sort(compareIds);
  if (loose.length > 0) {
    hints.push(`Variables without links: ${list(loose)}. Link them into the story or remove them.`);
  }
  return hints;
}
