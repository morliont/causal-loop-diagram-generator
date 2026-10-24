import { findLoops } from "@/analysis/loops";
import { labelLoops, type LabelledLoop } from "@/analysis/numbering";
import type { Rejection } from "@/commands/apply";
import type { ChangeSummary, RecordDiff } from "@/commands/summary";
import { compareIds } from "@/model/ids";
import type { Diagram } from "@/model/schema";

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

  const lines = [`TITLE: ${d.title}`];
  if (d.context) lines.push(`CONTEXT: ${d.context}`);
  lines.push(`VARIABLES: ${variables.map((v) => `${v.id} ${v.name}`).join(" | ")}`);
  lines.push(
    `LINKS: ${links
      .map((l) => `${l.id} ${l.from}>${l.to} ${l.polarity}${l.delay ? " delay" : ""}`)
      .join(" | ")}`,
  );
  const loopText = loops
    .map((l) => `${l.label}${l.name ? ` "${l.name}"` : ""} (${kind(l)}): ${l.variables.join(">")}`)
    .join(" | ");
  lines.push(
    `LOOPS: ${[loopText, analysis.complete ? "" : "partially analysed"].filter(Boolean).join(" | ")}`,
  );
  return lines.join("\n");
}

const quoted = (loop: LabelledLoop) => (loop.name ? `${loop.label} '${loop.name}'` : loop.label);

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
  for (const loop of created) lines.push(`New loop: ${quoted(loop)} (${kind(loop)})`);
  for (const { before, after } of retyped) {
    const name = after.name ? ` '${after.name}'` : "";
    lines.push(`${before.label} → ${after.label}${name} (now ${kind(after)})`);
  }
  for (const loop of broken) lines.push(`Loop ${quoted(loop)} broken`);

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
      .map((r) => `#${r.index} ${opOf(commands, r.index)}: ${r.reason}`)
      .join("; ");
    lines.push(`${noun(rejected.length, "change")} could not be applied: ${reasons}`);
  }
  return lines.length > 0 ? lines.join("\n") : "No changes.";
}
