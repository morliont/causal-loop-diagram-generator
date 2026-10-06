import type { LabelledLoop } from "@/analysis/numbering";
import { compareIds } from "@/model/ids";
import { getOwn } from "@/model/records";
import type { Diagram } from "@/model/schema";
import { stableEqual } from "@/model/stable";

export interface RecordDiff {
  added: string[];
  updated: string[];
  removed: string[];
}

export interface LoopDiff {
  created: LabelledLoop[];
  broken: LabelledLoop[];
  retyped: { before: LabelledLoop; after: LabelledLoop }[];
  /** Current loops whose name differs from the original diagram's entry. */
  named: { key: string; label: string; name: string }[];
  /** Current loops whose story (for their current type) was set, changed or cleared ("" ). */
  described: { key: string; label: string; description: string }[];
}

export interface ChangeSummary {
  variables: RecordDiff;
  links: RecordDiff;
  loops: LoopDiff;
  contextChanged: boolean;
  titleChanged: boolean;
}

export function diffRecords(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): RecordDiff {
  return {
    added: Object.keys(after)
      .filter((k) => !Object.hasOwn(before, k))
      .sort(compareIds),
    updated: Object.keys(after)
      .filter((k) => Object.hasOwn(before, k) && !stableEqual(before[k], after[k]))
      .sort(compareIds),
    removed: Object.keys(before)
      .filter((k) => !Object.hasOwn(after, k))
      .sort(compareIds),
  };
}

export function diffLoops(
  before: readonly LabelledLoop[],
  after: readonly LabelledLoop[],
  originalEntries: Diagram["loops"],
): LoopDiff {
  const beforeByKey = new Map(before.map((l) => [l.key, l]));
  const afterByKey = new Map(after.map((l) => [l.key, l]));
  return {
    created: after.filter((l) => !beforeByKey.has(l.key)),
    broken: before.filter((l) => !afterByKey.has(l.key)),
    retyped: after.flatMap((l) => {
      const previous = beforeByKey.get(l.key);
      return previous && previous.type !== l.type ? [{ before: previous, after: l }] : [];
    }),
    named: after.flatMap((l) =>
      l.name !== undefined && l.name !== getOwn(originalEntries, l.key)?.name
        ? [{ key: l.key, label: l.label, name: l.name }]
        : [],
    ),
    described: after.flatMap((l) =>
      (l.description ?? "") !== (getOwn(originalEntries, l.key)?.description?.[l.type] ?? "")
        ? [{ key: l.key, label: l.label, description: l.description ?? "" }]
        : [],
    ),
  };
}

export function summarize(
  original: Diagram,
  final: Diagram,
  before: readonly LabelledLoop[],
  after: readonly LabelledLoop[],
): ChangeSummary {
  return {
    variables: diffRecords(original.variables, final.variables),
    links: diffRecords(original.links, final.links),
    loops: diffLoops(before, after, original.loops),
    contextChanged: original.context !== final.context,
    titleChanged: original.title !== final.title,
  };
}
