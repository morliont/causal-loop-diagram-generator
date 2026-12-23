import type { LabelledLoop } from "@/analysis/numbering";
import { coachingFor } from "@/analysis/patterns";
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
 * instructions it read at the start. No titles or descriptions; the one name it may
 * quote is a variable name from the behavior line, and those are in the response anyway.
 */
export function diagramHints(d: Diagram, loops: LabelledLoop[], loopsComplete = true): string[] {
  const hints: string[] = [];
  // First: the behavior shape outranks tidying hints. The pattern library says it in
  // plain words about this diagram's own variables; the one-sided shapes fall back to
  // the coarse hint (#68).
  const coaching = coachingFor(d, loops, loopsComplete);
  if (coaching !== undefined) hints.push(coaching.sentence);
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
  // #72: the person pinned these, so a rebuild has to work around them.
  const locked = Object.values(d.variables)
    .filter((v) => v.locked)
    .sort((a, b) => compareIds(a.id, b.id))
    .map((v) => `${v.id} ${v.name}`);
  if (locked.length > 0) {
    hints.push(
      `Locked by the person: ${list(locked)}. Build around these: edits that change or remove them are refused, so keep their names and add links from them instead.`,
    );
  }
  return hints;
}
