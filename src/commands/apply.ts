import { findLoops, loopType, type LoopAnalysis, type LoopType } from "@/analysis/loops";
import { labelLoops, numberLoops } from "@/analysis/numbering";
import { CAPS } from "@/model/caps";
import { TEMP_ID } from "@/model/ids";
import { nameKey, normalizeName } from "@/model/names";
import { canonicalKey } from "@/model/loopKey";
import { getOwn } from "@/model/records";
import { formatIssues } from "@/model/result";
import type { Diagram, LoopEntry, Polarity } from "@/model/schema";
import { stableEqual } from "@/model/stable";
import { commandSchema, type Command } from "./schema";
import { summarize, type ChangeSummary } from "./summary";

export type Source = "ai" | "user";

export interface Rejection {
  index: number;
  reason: string;
  /**
   * Ids of the locked variables the command was refused for (#72). Machine-readable on
   * purpose: the response can name them without the model parsing the reason text.
   */
  locked?: string[];
}

export interface ApplyOptions {
  source: Source;
  now: string;
}

export interface ApplyResult {
  diagram: Diagram;
  summary: ChangeSummary;
  rejected: Rejection[];
  changed: boolean;
  analysis: LoopAnalysis;
}

const AI_FORBIDDEN: ReadonlySet<Command["op"]> = new Set<Command["op"]>([
  "moveVariable",
  "setLinkBend",
]);

type Resolved = { id: string } | { error: string };

/** Why a command was refused: a plain reason, or a reason naming locked variables. */
type Failure = string | { reason: string; locked: string[] };

/**
 * #72: a locked variable refuses assistant edits that would change or remove it. The
 * reason names the variable (id and name) and says what to do instead. Human edits,
 * undo and link changes (building *around* the variable) are not blocked.
 */
function lockedFailure(variable: { id: string; name: string }): Failure {
  return {
    reason: `variable ${variable.id} (${variable.name}) is locked — build around it`,
    locked: [variable.id],
  };
}

/** Normalises a name and checks it against its cap (NFC can make a string longer). */
function normalizeWithin(
  value: string,
  what: string,
  max: number,
): { value: string } | { error: string } {
  const normalized = normalizeName(value);
  if (!normalized) return { error: `${what} is empty` };
  if (normalized.length > max) return { error: `${what} is too long (max ${max})` };
  return { value: normalized };
}

/**
 * Validates and applies a batch of edit commands in order, each against the state
 * left by the previous ones. AI batches apply their valid subset; user batches are
 * all-or-nothing. Loops are re-analysed and numbered once at the end. The input
 * diagram is never mutated. New variables get position {col: 0, row: 0}; the caller
 * must place them (layout) before committing.
 */
export function applyBatch(
  original: Diagram,
  commands: unknown,
  options: ApplyOptions,
): ApplyResult {
  const originalAnalysis = findLoops(original);
  const beforeLoops = labelLoops(original, originalAnalysis);
  const unchanged = (rejected: Rejection[]): ApplyResult => ({
    diagram: original,
    summary: summarize(original, original, beforeLoops, beforeLoops),
    rejected,
    changed: false,
    analysis: originalAnalysis,
  });

  if (!Array.isArray(commands)) {
    return unchanged([{ index: 0, reason: "commands must be an array" }]);
  }
  if (commands.length > CAPS.maxBatchCommands) {
    return unchanged([{ index: 0, reason: `too many commands (max ${CAPS.maxBatchCommands})` }]);
  }
  const labelToKey = new Map(beforeLoops.map((l) => [l.label, l.key]));

  const draft: Diagram = structuredClone(original);
  const temps = new Map<string, string>();
  const rejectedTemps = new Set<string>();
  const rejected: Rejection[] = [];
  const deferredLoopUpdates: DeferredLoopUpdate[] = [];

  /** Resolves a variable id or temp id to a variable that exists in the draft right now. */
  const resolveVariable = (ref: string): Resolved => {
    let id = ref;
    if (TEMP_ID.test(ref)) {
      if (rejectedTemps.has(ref)) return { error: `depends on rejected command (${ref})` };
      const mapped = temps.get(ref);
      if (!mapped) return { error: `unknown temp id ${ref}` };
      id = mapped;
    }
    return Object.hasOwn(draft.variables, id) ? { id } : { error: `unknown variable ${id}` };
  };

  const variableNamed = (name: string, exceptId?: string): string | undefined =>
    Object.values(draft.variables).find(
      (v) => v.id !== exceptId && nameKey(v.name) === nameKey(name),
    )?.id;

  const applyOne = (cmd: Command, index: number): Failure | null => {
    if (options.source === "ai" && AI_FORBIDDEN.has(cmd.op)) {
      return `${cmd.op} is not available to the AI`;
    }
    switch (cmd.op) {
      case "addVariable": {
        if (cmd.tempId !== undefined && (temps.has(cmd.tempId) || rejectedTemps.has(cmd.tempId))) {
          return `duplicate tempId ${cmd.tempId}`;
        }
        if (options.source === "ai" && cmd.tempId === undefined) return "tempId is required";
        if (Object.keys(draft.variables).length >= CAPS.variables) {
          return `variable limit (${CAPS.variables}) reached`;
        }
        const normalized = normalizeWithin(cmd.name, "name", CAPS.nameLength);
        if ("error" in normalized) return normalized.error;
        const name = normalized.value;
        const existing = variableNamed(name);
        if (existing) return `name exists as ${existing}`;
        if (draft.counters.nextVariable >= CAPS.maxCounter) return "variable id limit reached";
        const id = `v${draft.counters.nextVariable}`;
        draft.counters.nextVariable += 1;
        draft.variables[id] = {
          id,
          name,
          ...(cmd.description?.trim() ? { description: cmd.description.trim() } : {}),
          position: { col: 0, row: 0 },
        };
        if (cmd.tempId !== undefined) temps.set(cmd.tempId, id);
        return null;
      }
      case "updateVariable": {
        const resolved = resolveVariable(cmd.variable);
        if ("error" in resolved) return resolved.error;
        const variable = getOwn(draft.variables, resolved.id)!;
        if (options.source === "ai" && variable.locked) return lockedFailure(variable);
        if (cmd.name !== undefined) {
          const normalized = normalizeWithin(cmd.name, "name", CAPS.nameLength);
          if ("error" in normalized) return normalized.error;
          const existing = variableNamed(normalized.value, variable.id);
          if (existing) return `name exists as ${existing}`;
          variable.name = normalized.value;
        }
        if (cmd.description !== undefined) {
          const text = cmd.description.trim();
          if (text === "") delete variable.description;
          else variable.description = text;
        }
        return null;
      }
      case "removeVariable": {
        const resolved = resolveVariable(cmd.variable);
        if ("error" in resolved) return resolved.error;
        const variable = getOwn(draft.variables, resolved.id)!;
        if (options.source === "ai" && variable.locked) return lockedFailure(variable);
        delete draft.variables[resolved.id];
        for (const link of Object.values(draft.links)) {
          if (link.from === resolved.id || link.to === resolved.id) delete draft.links[link.id];
        }
        return null;
      }
      case "lockVariable":
      case "unlockVariable": {
        const resolved = resolveVariable(cmd.variable);
        if ("error" in resolved) return resolved.error;
        const variable = getOwn(draft.variables, resolved.id)!;
        // Idempotent: locking a locked variable (or unlocking a free one) changes nothing.
        if (cmd.op === "lockVariable") variable.locked = true;
        else delete variable.locked;
        return null;
      }
      case "addLink": {
        const from = resolveVariable(cmd.from);
        if ("error" in from) return from.error;
        const to = resolveVariable(cmd.to);
        if ("error" in to) return to.error;
        if (from.id === to.id) return "a variable cannot link to itself";
        const existing = Object.values(draft.links).find(
          (l) => l.from === from.id && l.to === to.id,
        );
        if (existing) return `link exists as ${existing.id}`;
        if (Object.keys(draft.links).length >= CAPS.links) {
          return `link limit (${CAPS.links}) reached`;
        }
        if (draft.counters.nextLink >= CAPS.maxCounter) return "link id limit reached";
        const id = `l${draft.counters.nextLink}`;
        draft.counters.nextLink += 1;
        draft.links[id] = {
          id,
          from: from.id,
          to: to.id,
          polarity: cmd.polarity,
          delay: cmd.delay ?? false,
          ...(cmd.explanation?.trim() ? { explanation: cmd.explanation.trim() } : {}),
        };
        return null;
      }
      case "updateLink": {
        const link = getOwn(draft.links, cmd.link);
        if (!link) return `unknown link ${cmd.link}`;
        // Spec §6: the AI cannot see explanations, so its sign flip drops the old reason
        // (written for the old direction) unless it supplies a new one.
        const aiFlip =
          options.source === "ai" && cmd.polarity !== undefined && cmd.polarity !== link.polarity;
        if (aiFlip && cmd.explanation === undefined) delete link.explanation;
        if (cmd.polarity !== undefined) link.polarity = cmd.polarity;
        if (cmd.delay !== undefined) link.delay = cmd.delay;
        if (cmd.explanation !== undefined) {
          const text = cmd.explanation.trim();
          if (text === "") delete link.explanation;
          else link.explanation = text;
        }
        return null;
      }
      case "removeLink": {
        if (!Object.hasOwn(draft.links, cmd.link)) return `unknown link ${cmd.link}`;
        delete draft.links[cmd.link];
        return null;
      }
      case "updateLoop": {
        if (cmd.name === undefined && cmd.description === undefined) {
          return "updateLoop needs a name or a description";
        }
        let name: string | undefined;
        if (cmd.name !== undefined && cmd.name.trim() !== "") {
          const normalized = normalizeWithin(cmd.name, "loop name", CAPS.loopNameLength);
          if ("error" in normalized) return normalized.error;
          name = normalized.value;
        } else if (cmd.name !== undefined) name = "";
        const change = { name, description: cmd.description?.trim() };
        // Labels resolve against the loops before the batch, but every update is applied
        // after the batch, so a story is filed under the loop's final type.
        if (typeof cmd.loop === "string") {
          const key = labelToKey.get(cmd.loop);
          if (!key) return `unknown loop ${cmd.loop}`;
          deferredLoopUpdates.push({ index, loop: key.split(">"), byLabel: true, change });
          return null;
        }
        deferredLoopUpdates.push({ index, loop: cmd.loop, byLabel: false, change });
        return null;
      }
      case "setContext": {
        draft.context = cmd.text;
        return null;
      }
      case "setTitle": {
        if (options.source === "ai" && draft.titleSetByUser) return "the title was set by the user";
        const normalized = normalizeWithin(cmd.title, "title", CAPS.titleLength);
        if ("error" in normalized) return normalized.error;
        draft.title = normalized.value;
        if (options.source === "user") draft.titleSetByUser = true;
        return null;
      }
      case "moveVariable": {
        const resolved = resolveVariable(cmd.variable);
        if ("error" in resolved) return resolved.error;
        getOwn(draft.variables, resolved.id)!.position = { ...cmd.position };
        return null;
      }
      case "setLinkBend": {
        const link = getOwn(draft.links, cmd.link);
        if (!link) return `unknown link ${cmd.link}`;
        link.bend = cmd.bend;
        return null;
      }
    }
  };

  commands.forEach((raw: unknown, index) => {
    const parsed = commandSchema.safeParse(raw);
    if (!parsed.success) {
      rejected.push({ index, reason: formatIssues(parsed.error) });
      // A malformed addVariable still poisons its tempId, so dependants are rejected.
      const loose = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
      const tempId = Object.hasOwn(loose, "tempId") ? loose.tempId : undefined;
      if (
        Object.hasOwn(loose, "op") &&
        loose.op === "addVariable" &&
        typeof tempId === "string" &&
        TEMP_ID.test(tempId) &&
        !temps.has(tempId)
      ) {
        rejectedTemps.add(tempId);
      }
      return;
    }
    const cmd = parsed.data;
    const failure = applyOne(cmd, index);
    if (failure === null) return;
    rejected.push(typeof failure === "string" ? { index, reason: failure } : { index, ...failure });
    if (cmd.op === "addVariable" && cmd.tempId !== undefined && !temps.has(cmd.tempId)) {
      rejectedTemps.add(cmd.tempId);
    }
  });

  applyDeferredLoopUpdates(draft, deferredLoopUpdates, resolveVariable, rejected);
  rejected.sort((a, b) => a.index - b.index);

  if (options.source === "user" && rejected.length > 0) return unchanged(rejected);

  const analysis = findLoops(draft);
  const numbered = numberLoops(draft, analysis);
  const changed = !stableEqual(original, numbered);
  const diagram = changed ? { ...numbered, updatedAt: options.now } : original;
  const afterLoops = labelLoops(diagram, analysis);
  return {
    diagram,
    summary: summarize(original, diagram, beforeLoops, afterLoops),
    rejected,
    changed,
    analysis,
  };
}

/** A loop update; an empty string clears the field. */
interface LoopChange {
  name?: string;
  description?: string;
}

/**
 * A loop given by label (already resolved to its ids) or by variable refs. A loop
 * given by label may be broken by the batch: its name can still change, its story not.
 */
interface DeferredLoopUpdate {
  index: number;
  loop: string[];
  byLabel: boolean;
  change: LoopChange;
}

/** The loop's type from the signs of its links in the draft; null if a link is missing. */
function loopTypeIn(draft: Diagram, ids: readonly string[]): LoopType | null {
  const polarities: Polarity[] = [];
  for (let i = 0; i < ids.length; i++) {
    const from = ids[i]!;
    const to = ids[(i + 1) % ids.length]!;
    const link = Object.values(draft.links).find((l) => l.from === from && l.to === to);
    if (!link) return null;
    polarities.push(link.polarity);
  }
  return loopType(polarities);
}

/**
 * Sets a loop's name and/or its story for the loop's type in the final draft (`type`).
 * Each type keeps its own story, so flipping a loop back shows its old story again.
 * An entry left with no numbers, name or story is removed.
 */
function updateLoopEntry(
  draft: Diagram,
  ids: readonly string[],
  change: LoopChange,
  type: LoopType | null,
): string | null {
  const key = canonicalKey(ids);
  const entry: LoopEntry = { ...(getOwn(draft.loops, key) ?? { numbers: {} }) };
  if (change.name === "") delete entry.name;
  else if (change.name !== undefined) entry.name = change.name;
  if (change.description !== undefined) {
    if (!type) return "the loop no longer exists";
    const stories = { ...entry.description };
    if (change.description === "") delete stories[type];
    else stories[type] = change.description;
    if (stories.R || stories.B) entry.description = stories;
    else delete entry.description;
  }
  const empty =
    Object.keys(entry.numbers).length === 0 && entry.name === undefined && !entry.description;
  if (empty) delete draft.loops[key];
  else draft.loops[key] = entry;
  return null;
}

/**
 * Updates loops given as variable lists. Runs after all other commands so a batch
 * can create a loop and name it; every consecutive pair (and last -> first) must be
 * linked in the final draft. Works for loops beyond the analysis cap too.
 */
function applyDeferredLoopUpdates(
  draft: Diagram,
  deferred: DeferredLoopUpdate[],
  resolveVariable: (ref: string) => Resolved,
  rejected: Rejection[],
): void {
  for (const item of deferred) {
    const ids = item.byLabel ? item.loop : resolveLoop(draft, item.loop, resolveVariable);
    if (typeof ids === "string") {
      rejected.push({ index: item.index, reason: ids });
      continue;
    }
    const failure = updateLoopEntry(draft, ids, item.change, loopTypeIn(draft, ids));
    if (failure) rejected.push({ index: item.index, reason: failure });
  }
}

/** Resolves a variable list to ids that form a loop in the draft, or an error message. */
function resolveLoop(
  draft: Diagram,
  refs: readonly string[],
  resolveVariable: (ref: string) => Resolved,
): string[] | string {
  const ids: string[] = [];
  for (const ref of refs) {
    const resolved = resolveVariable(ref);
    if ("error" in resolved) return resolved.error;
    ids.push(resolved.id);
  }
  if (new Set(ids).size !== ids.length) return "loop lists a variable twice";
  for (let i = 0; i < ids.length; i++) {
    const from = ids[i]!;
    const to = ids[(i + 1) % ids.length]!;
    if (!Object.values(draft.links).some((l) => l.from === from && l.to === to)) {
      return `no link from ${from} to ${to}`;
    }
  }
  return ids;
}
