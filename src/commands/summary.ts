import type { LabelledLoop } from "@/analysis/numbering";
import { compareIds } from "@/model/ids";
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
      .filter((k) => !(k in before))
      .sort(compareIds),
    updated: Object.keys(after)
      .filter((k) => k in before && !stableEqual(before[k], after[k]))
      .sort(compareIds),
    removed: Object.keys(before)
      .filter((k) => !(k in after))
      .sort(compareIds),
  };
}

export function diffLoops(
  before: readonly LabelledLoop[],
  after: readonly LabelledLoop[],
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
    loops: diffLoops(before, after),
    contextChanged: original.context !== final.context,
    titleChanged: original.title !== final.title,
  };
}
