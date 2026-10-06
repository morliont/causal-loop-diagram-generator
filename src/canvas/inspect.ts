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
  if (text.length > max) return { error: `Keep it under ${max} characters.` };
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
