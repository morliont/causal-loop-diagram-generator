import { findLoops } from "@/analysis/loops";
import { labelLoops } from "@/analysis/numbering";
import { applyBatch } from "@/commands/apply";
import { createEmptyDiagram } from "@/model/diagram";
import type { Diagram, Polarity } from "@/model/schema";
import { editorReducer, startEditor } from "@/store/editor";

/** One eval case (src/evals/cases/*.json): a description and its answer key. */
export interface EvalCase {
  id: string;
  title: string;
  source: string;
  difficulty: "easy" | "medium" | "hard";
  description: string;
  /**
   * The diagram the conversation starts from, built with ordinary commands (#72: on the
   * site the person locks part of a draft, then asks for a rebuild). Absent means an
   * empty diagram, as in a first draft. Built with source "user", like the person's own
   * hand edits.
   */
  start?: { title: string; commands: unknown[] };
  expected: {
    variables: { key: string; name: string; synonyms: string[]; core: boolean }[];
    links: { from: string; to: string; polarity: Polarity; delay: boolean; core: boolean }[];
    loops: { variables: string[]; type: "R" | "B"; core: boolean; story: string }[];
  };
  notes: string;
}

/** One model's answer to a case (src/evals/runs/<model>/<case>.json). */
export interface EvalRun {
  caseId: string;
  model: string;
  reply: string;
  /** Null when the model asked a question instead of drawing. */
  commands: unknown[] | null;
}

export interface Score {
  caseId: string;
  model: string;
  /** Every command was accepted. */
  valid: boolean;
  rejected: string[];
  variables: number;
  /** Share of core expected variables found (0–1). */
  coreVariables: number;
  coreLinks: number;
  /** Of the expected links found, the share with the right sign. */
  signs: number;
  /** Of the expected links found, the share with the right delay mark. */
  delays: number;
  coreLoops: number;
  /** Of the expected loops found, the share with the right type. */
  loopTypes: number;
  /** Of all loops in the draft, the share with both a name and a story. */
  namedLoops: number;
  /** Variables the person had locked in the starting diagram. */
  locksTotal: number;
  /** Of those, the ones still there with the same name (the model built around them). */
  locksHeld: number;
  /** Commands refused for naming a locked variable: the guard did its job. */
  lockViolations: number;
  /** Expected variable key → the draft's variable name, for reading the report. */
  matches: Record<string, string>;
  diagram: Diagram;
}

const STOP = new Set(["the", "a", "an", "of", "in", "on", "to", "for", "and", "our", "my", "per"]);
const words = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w))
    .map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w));

/** 1 for the same words, else the share of shared words (Jaccard), 0 for none. */
export function nameSimilarity(a: string, b: string): number {
  const x = new Set(words(a));
  const y = new Set(words(b));
  if (x.size === 0 || y.size === 0) return 0;
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / new Set([...x, ...y]).size;
}

/** Below this, a draft's variable does not count as the expected one. */
const MATCH_THRESHOLD = 0.5;

/**
 * Pairs expected variables with the draft's, best similarity first, each used once. A
 * variable matches on its name or any synonym.
 */
export function matchVariables(c: EvalCase, d: Diagram): Map<string, string> {
  const pairs: { key: string; id: string; score: number }[] = [];
  for (const e of c.expected.variables)
    for (const v of Object.values(d.variables)) {
      const score = Math.max(...[e.name, ...e.synonyms].map((n) => nameSimilarity(n, v.name)));
      if (score >= MATCH_THRESHOLD) pairs.push({ key: e.key, id: v.id, score });
    }
  pairs.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key) || a.id.localeCompare(b.id));
  const byKey = new Map<string, string>();
  const used = new Set<string>();
  for (const p of pairs)
    if (!byKey.has(p.key) && !used.has(p.id)) {
      byKey.set(p.key, p.id);
      used.add(p.id);
    }
  return byKey;
}

const share = (hit: number, total: number) => (total === 0 ? 1 : hit / total);

/**
 * The draft's link from one expected variable to another, either direct or through
 * variables the answer key does not have (e.g. "Cars on order" between orders and
 * deliveries). The chain's sign is the product of its signs; it is delayed if any
 * link on it is. Shortest chain first; null when there is none.
 */
function viaExtras(
  d: Diagram,
  from: string,
  to: string,
  matched: Set<string>,
): { polarity: Polarity; delay: boolean } | null {
  type Path = { at: string; polarity: Polarity; delay: boolean };
  let frontier: Path[] = [{ at: from, polarity: "+", delay: false }];
  const seen = new Set([from]);
  while (frontier.length > 0) {
    const next: Path[] = [];
    for (const p of frontier)
      for (const l of Object.values(d.links)) {
        if (l.from !== p.at) continue;
        const path: Path = {
          at: l.to,
          polarity: p.polarity === l.polarity ? "+" : "-",
          delay: p.delay || l.delay,
        };
        if (l.to === to) return path;
        if (matched.has(l.to) || seen.has(l.to)) continue;
        seen.add(l.to);
        next.push(path);
      }
    frontier = next;
  }
  return null;
}

/** Builds the case's starting diagram with the person's own commands (source "user"). */
function startOf(c: EvalCase, empty: Diagram): Diagram {
  const start = c.start;
  if (!start) return empty;
  const built = applyBatch(empty, [{ op: "setTitle", title: start.title }, ...start.commands], {
    source: "user",
    now: empty.updatedAt,
  });
  if (built.rejected.length > 0) {
    // A broken starting diagram would make the case silently meaningless; fail loudly.
    const reasons = built.rejected.map((r) => `#${r.index}: ${r.reason}`).join("; ");
    throw new Error(`eval case ${c.id} has an invalid start: ${reasons}`);
  }
  return built.diagram;
}

/** Applies a run the way the chat will (one AI step into the case's starting diagram) and scores it. */
export function scoreRun(c: EvalCase, run: EvalRun): Score {
  const empty = createEmptyDiagram({
    id: "00000000-0000-4000-8000-000000000000",
    now: "2026-01-01T00:00:00.000Z",
  });
  const base = c.start ? startOf(c, empty) : empty;
  const commands = run.commands ?? [];
  const checked = applyBatch(base, commands, { source: "ai", now: base.updatedAt });
  const s = [
    { type: "lock", changeSetId: "eval" } as const,
    {
      type: "apply",
      commands: commands as never,
      now: base.updatedAt,
      source: "ai",
      changeSetId: "eval",
    } as const,
  ].reduce(editorReducer, startEditor(base));
  const d = s.history.present.diagram;

  // #72: the person's locks are part of the starting diagram; a rebuild must leave them be.
  const lockedBefore = Object.values(base.variables).filter((v) => v.locked);
  const locksHeld = lockedBefore.filter((v) => d.variables[v.id]?.name === v.name).length;
  const lockViolations = checked.rejected.filter((r) => r.locked?.length).length;

  const match = matchVariables(c, d);
  const core = c.expected.variables.filter((v) => v.core);
  const matched = new Set(match.values());
  const found = c.expected.links.flatMap((e) => {
    const from = match.get(e.from);
    const to = match.get(e.to);
    const path = from && to ? viaExtras(d, from, to, matched) : null;
    return path ? [{ e, link: path }] : [];
  });
  // An expected loop counts when a draft loop runs through its variables in the same
  // order, possibly with extra (unexpected) variables in between.
  const loops = findLoops(d).loops;
  const labelled = labelLoops(d, { loops, complete: true });
  const loopFound = c.expected.loops.flatMap((e) => {
    const ids = e.variables.map((k) => match.get(k));
    if (ids.some((id) => id === undefined)) return [];
    const loop = loops.find((l) => {
      const own = l.variables.filter((v) => matched.has(v));
      if (own.length !== ids.length) return false;
      const start = own.indexOf(ids[0]!);
      return start >= 0 && ids.every((id, i) => own[(start + i) % own.length] === id);
    });
    return loop ? [{ e, loop }] : [];
  });

  return {
    caseId: c.id,
    model: run.model,
    valid: checked.rejected.length === 0 && run.commands !== null,
    rejected: checked.rejected.map((r) => `#${r.index}: ${r.reason}`),
    variables: Object.keys(d.variables).length,
    coreVariables: share(core.filter((v) => match.has(v.key)).length, core.length),
    coreLinks: share(
      found.filter(({ e }) => e.core).length,
      c.expected.links.filter((e) => e.core).length,
    ),
    signs: share(found.filter(({ e, link }) => e.polarity === link.polarity).length, found.length),
    delays: share(found.filter(({ e, link }) => e.delay === link.delay).length, found.length),
    coreLoops: share(
      loopFound.filter(({ e }) => e.core).length,
      c.expected.loops.filter((e) => e.core).length,
    ),
    namedLoops: share(labelled.filter((l) => l.name && l.description).length, labelled.length),
    locksTotal: lockedBefore.length,
    locksHeld,
    lockViolations,
    loopTypes: share(
      loopFound.filter(({ e, loop }) => e.type === loop.type).length,
      loopFound.length,
    ),
    matches: Object.fromEntries([...match].map(([key, id]) => [key, d.variables[id]!.name])),
    diagram: d,
  };
}
