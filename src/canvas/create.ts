import type { Command } from "@/commands/schema";
import { boxSize, GRID, type Point } from "@/layout/grid";
import { CAPS } from "@/model/caps";
import { nameKey, normalizeName } from "@/model/names";
import { getOwn } from "@/model/records";
import type { Diagram } from "@/model/schema";
import { snapToCell } from "./drag";

export type NewVariable =
  { commands: Command[]; id: string } | { error: string } | { cancel: true };

/**
 * Spec §7: a variable typed after double-clicking the canvas. One batch (one undo
 * step) adds it and places its box centred on `centre` (flow coordinates), snapped to
 * the grid. An empty name cancels. The checks mirror applyBatch, which stays
 * authoritative.
 */
export function newVariable(d: Diagram, raw: string, centre: Point): NewVariable {
  const name = normalizeName(raw);
  if (!name) return { cancel: true };
  if (name.length > CAPS.nameLength)
    return { error: `Names can be at most ${CAPS.nameLength} characters.` };
  const clash = Object.values(d.variables).find((v) => nameKey(v.name) === nameKey(name));
  if (clash) return { error: `“${clash.name}” already exists. Variable names must be unique.` };
  if (Object.keys(d.variables).length >= CAPS.variables)
    return { error: `A diagram can have at most ${CAPS.variables} variables.` };
  const size = boxSize(name);
  const position = snapToCell({
    x: centre.x - (size.cols * GRID) / 2,
    y: centre.y - (size.rows * GRID) / 2,
  });
  return {
    commands: [
      { op: "addVariable", tempId: "t1", name },
      { op: "moveVariable", variable: "t1", position },
    ],
    id: `v${d.counters.nextVariable}`,
  };
}

export type NewLink = { commands: Command[]; id: string } | { error: string };

/**
 * Spec §7: a link drawn from one box to another, + by default (the inspector or a
 * click on the sign flips it). Self-links, duplicates and a full diagram are refused
 * with a message; applyBatch stays authoritative.
 */
export function newLink(d: Diagram, from: string, to: string): NewLink {
  const name = (id: string) => getOwn(d.variables, id)?.name ?? id;
  if (from === to)
    return { error: "A variable cannot affect itself directly. Link it through another variable." };
  if (Object.values(d.links).some((l) => l.from === from && l.to === to))
    return { error: `There is already a link from ${name(from)} to ${name(to)}.` };
  if (Object.keys(d.links).length >= CAPS.links)
    return { error: `A diagram can have at most ${CAPS.links} links.` };
  return {
    commands: [{ op: "addLink", from, to, polarity: "+" }],
    id: `l${d.counters.nextLink}`,
  };
}
