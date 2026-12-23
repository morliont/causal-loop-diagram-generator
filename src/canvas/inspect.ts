import type { LabelledLoop } from "@/analysis/numbering";
import type { Command } from "@/commands/schema";
import { CAPS } from "@/model/caps";
import { nameKey, normalizeName } from "@/model/names";
import { getOwn } from "@/model/records";
import type { Diagram, Polarity } from "@/model/schema";

/**
 * An edit from the inspector: the command to apply (null when nothing changed) or a
 * message for the user. The checks mirror applyBatch, which stays authoritative.
 */
export type Edit = { command: Command | null } | { error: string };

/** Spec §7 sign reading: what + or − means for this link, in words. Never typed by hand. */
export function signReading(
  polarity: Polarity,
  delay: boolean,
  cause: string,
  effect: string,
): string {
  const text =
    polarity === "+"
      ? `Same direction: when ${cause} rises, ${effect} rises; when it falls, ${effect} falls`
      : `Opposite direction: when ${cause} rises, ${effect} falls; when it falls, ${effect} rises`;
  return delay ? `${text} — after a delay.` : `${text}.`;
}

export function nameEdit(d: Diagram, id: string, raw: string): Edit {
  const variable = getOwn(d.variables, id);
  if (!variable) return { command: null };
  const name = normalizeName(raw);
  if (!name) return { error: "A variable needs a name." };
  if (name.length > CAPS.nameLength)
    return { error: `Names can be at most ${CAPS.nameLength} characters.` };
  if (name === variable.name) return { command: null };
  const clash = Object.values(d.variables).find(
    (v) => v.id !== id && nameKey(v.name) === nameKey(name),
  );
  if (clash) return { error: `“${clash.name}” already exists. Variable names must be unique.` };
  return { command: { op: "updateVariable", variable: id, name } };
}

/** Trimmed free text; an empty text clears it. */
function textEdit(
  raw: string,
  current: string | undefined,
  max: number,
  command: (text: string) => Command,
): Edit {
  const text = raw.trim();
  if (text.length > max) return { error: `Use at most ${max} characters.` };
  if (text === (current ?? "")) return { command: null };
  return { command: command(text) };
}

export function descriptionEdit(d: Diagram, id: string, raw: string): Edit {
  const variable = getOwn(d.variables, id);
  if (!variable) return { command: null };
  return textEdit(raw, variable.description, CAPS.descriptionLength, (description) => ({
    op: "updateVariable",
    variable: id,
    description,
  }));
}

export function explanationEdit(d: Diagram, id: string, raw: string): Edit {
  const link = getOwn(d.links, id);
  if (!link) return { command: null };
  return textEdit(raw, link.explanation, CAPS.explanationLength, (explanation) => ({
    op: "updateLink",
    link: id,
    explanation,
  }));
}

/**
 * #72: pin or unpin a variable from the inspector. A lock binds the assistant, not the
 * person's own edits, so the toggle is one ordinary undoable command like any other.
 */
export function lockEdit(d: Diagram, id: string, locked: boolean): Edit {
  const variable = getOwn(d.variables, id);
  if (!variable) return { command: null };
  if (!!variable.locked === locked) return { command: null };
  return { command: { op: locked ? "lockVariable" : "unlockVariable", variable: id } };
}

export interface WalkStep {
  id: string;
  name: string;
  up: boolean;
  /** The link leading into this step is delayed. */
  delayed: boolean;
  /** The link leading into this step; absent for the start. */
  via?: string;
}

export interface LoopWalk {
  /** Each variable once, in loop order, starting with a rise in the first. */
  steps: WalkStep[];
  /** The first variable again, after going round once. */
  returns: WalkStep;
  /** Plain-language result, e.g. "If Customers rises, it eventually falls again." */
  verdict: string;
  /** The loop type in words, plus a sentence about delays if there are any. */
  detail: string;
}

/**
 * Spec §7 loop walk: follows a rise in the loop's first variable around the loop,
 * flipping direction at every − link. Generated, never typed, so always correct.
 */
export function loopWalk(d: Diagram, loop: LabelledLoop): LoopWalk {
  const step = (index: number, up: boolean, via?: string): WalkStep => {
    const id = loop.variables[index % loop.variables.length]!;
    const delayed = via !== undefined && !!getOwn(d.links, via)?.delay;
    return { id, name: getOwn(d.variables, id)?.name ?? id, up, delayed, ...(via ? { via } : {}) };
  };
  const steps = [step(0, true)];
  let up = true;
  let delays = 0;
  loop.links.forEach((linkId, i) => {
    const link = getOwn(d.links, linkId);
    if (link?.polarity === "-") up = !up;
    if (link?.delay) delays += 1;
    if (i + 1 < loop.variables.length) steps.push(step(i + 1, up, linkId));
  });
  const returns = step(0, up, loop.links.at(-1));
  const start = returns.name;
  const parts = [loop.type === "R" ? "This loop reinforces itself." : "This loop balances itself."];
  if (delays === 1) parts.push("One link is delayed, so the effect takes a while to come round.");
  if (delays > 1)
    parts.push(`${delays} links are delayed, so the effect takes a while to come round.`);
  return {
    steps,
    returns,
    verdict:
      loop.type === "R"
        ? `If ${start} rises, it rises even further.`
        : `If ${start} rises, it eventually falls again.`,
    detail: parts.join(" "),
  };
}

/** Loop edits address the loop by its variables, which stay valid when labels change. */
export function loopNameEdit(loop: LabelledLoop, raw: string): Edit {
  const name = normalizeName(raw);
  if (name.length > CAPS.loopNameLength)
    return { error: `Names can be at most ${CAPS.loopNameLength} characters.` };
  if (name === (loop.name ?? "")) return { command: null };
  return { command: { op: "updateLoop", loop: loop.variables, name } };
}

export function loopDescriptionEdit(loop: LabelledLoop, raw: string): Edit {
  return textEdit(raw, loop.description, CAPS.descriptionLength, (description) => ({
    op: "updateLoop",
    loop: loop.variables,
    description,
  }));
}

/**
 * The loops a variable or link is part of, in the legend's order (spec §7 inspector:
 * "Part of"). Empty when it is in none.
 */
export function loopsThrough(
  loops: readonly LabelledLoop[],
  kind: "variable" | "link",
  id: string,
): LabelledLoop[] {
  return loops.filter((l) => (kind === "variable" ? l.variables : l.links).includes(id));
}
