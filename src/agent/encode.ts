import { findLoops } from "@/analysis/loops";
import { labelLoops, type LabelledLoop } from "@/analysis/numbering";
import type { Rejection } from "@/commands/apply";
import type { ChangeSummary, RecordDiff } from "@/commands/summary";
import { compareIds } from "@/model/ids";
import type { Diagram } from "@/model/schema";

/** Collapses whitespace runs (newlines included) so a text cannot forge a line of the encoding. */
const flat = (text: string) => text.replace(/\s+/g, " ").trim();

const kind = (loop: LabelledLoop) => (loop.type === "R" ? "reinforcing" : "balancing");

/**
 * The compact text the model reads to understand a diagram. Not included: positions,
 * bends, variable descriptions, link explanations and orphaned loops.
 */
export function encodeDiagram(d: Diagram): string {
  const analysis = findLoops(d);
  const loops = labelLoops(d, analysis);
  const variables = Object.values(d.variables).sort((a, b) => compareIds(a.id, b.id));
  const links = Object.values(d.links).sort((a, b) => compareIds(a.id, b.id));

  /** "NAME: value", with no trailing space when the value is empty. */
  const field = (name: string, value: string) => (value ? `${name}: ${value}` : `${name}:`);
  const lines = [`TITLE: ${flat(d.title)}`];
  if (flat(d.context ?? "")) lines.push(`CONTEXT: ${flat(d.context ?? "")}`);
  lines.push(
    field("VARIABLES", variables.map((v) => `${v.id} ${flat(v.name)}${lockedMark(v)}`).join(" | ")),
  );
  lines.push(
    field(
      "LINKS",
      links
        .map((l) => `${l.id} ${l.from}>${l.to} ${l.polarity}${l.delay ? " delay" : ""}`)
        .join(" | "),
    ),
  );
  const loopText = loops
    .map(
      (l) =>
        `${words(l.label, l.name ? `"${flat(l.name)}"` : "", `(${kind(l)})`)}: ${l.variables.join(">")}`,
    )
    .join(" | ");
  lines.push(
    field(
      "LOOPS",
      [loopText, analysis.complete ? "" : "partially analysed"].filter(Boolean).join(" | "),
    ),
  );
  return lines.join("\n");
}

const words = (...parts: string[]) => parts.filter(Boolean).join(" ");

/** #72: a locked variable is marked in the text the model reads, so it sees what is pinned. */
const lockedMark = (v: { locked?: boolean }) => (v.locked ? " [locked]" : "");

const quoted = (loop: LabelledLoop) =>
  [loop.label, loop.name ? `'${flat(loop.name)}'` : ""].filter(Boolean).join(" ");

const noun = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "2 variables and 3 links", or "" when both are zero. */
function counts(variables: number, links: number): string {
  return [variables > 0 ? noun(variables, "variable") : "", links > 0 ? noun(links, "link") : ""]
    .filter(Boolean)
    .join(" and ");
}

function countPart(verb: string, v: RecordDiff["added"], l: RecordDiff["added"]): string {
  const text = counts(v.length, l.length);
  return text ? `${text} ${verb}` : "";
}

function opOf(commands: readonly unknown[], index: number): string {
  const entry = commands[index];
  if (typeof entry === "object" && entry !== null && "op" in entry) {
    const { op } = entry;
    if (typeof op === "string") return op;
  }
  return "?";
}

/** What a batch did, for the model: loop changes, counts, then rejected commands. */
export function changeLine(
  summary: ChangeSummary,
  rejected: Rejection[],
  commands: unknown[],
): string {
  const { created, retyped, broken } = summary.loops;
  const lines: string[] = [];
  for (const loop of created) lines.push(words("New loop:", quoted(loop), `(${kind(loop)})`));
  for (const { before, after } of retyped) {
    lines.push(words(before.label, "→", quoted(after), `(now ${kind(after)})`));
  }
  for (const loop of broken) lines.push(words("Loop", quoted(loop), "broken"));

  const { variables, links } = summary;
  const segments = [
    countPart("added", variables.added, links.added),
    countPart("changed", variables.updated, links.updated),
    countPart("removed", variables.removed, links.removed),
    summary.titleChanged ? "title changed" : "",
    summary.contextChanged ? "context changed" : "",
  ].filter(Boolean);
  if (segments.length > 0) lines.push(segments.join(" · "));

  if (rejected.length > 0) {
    const reasons = rejected
      .map((r) => `#${r.index + 1} ${opOf(commands, r.index)}: ${r.reason}`)
      .join("; ");
    lines.push(`${noun(rejected.length, "change")} could not be applied: ${reasons}`);
  }
  return lines.length > 0 ? lines.join("\n") : "No changes.";
}
