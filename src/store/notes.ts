import type { LabelledLoop } from "@/analysis/numbering";
import type { ChangeSummary } from "@/commands/summary";

const title = (loop: LabelledLoop) => (loop.name ? `${loop.label} ${loop.name}` : loop.label);

/** "a", "a and b", "a, b and c". */
function list(items: string[]): string {
  return items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/**
 * Spec §7 loop note: what an edit did to the loops, in one or two sentences, or null
 * when no loop was broken, created or changed type.
 */
export function loopNote(summary: ChangeSummary): string | null {
  const { broken, created, retyped } = summary.loops;
  const parts: string[] = [];
  if (broken.length === 1) parts.push(`Loop ${title(broken[0]!)} is broken.`);
  if (broken.length > 1) parts.push(`Loops ${list(broken.map(title))} are broken.`);
  for (const { before, after } of retyped) {
    const kind = after.type === "R" ? "reinforcing" : "balancing";
    parts.push(`Loop ${title(before)} is now ${kind} (${after.label}).`);
  }
  if (created.length === 1) parts.push(`New loop: ${title(created[0]!)}.`);
  if (created.length > 1) parts.push(`New loops: ${list(created.map(title))}.`);
  return parts.length > 0 ? parts.join(" ") : null;
}
