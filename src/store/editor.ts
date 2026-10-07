import { applyBatch, type ApplyResult, type Source } from "@/commands/apply";
import type { Command } from "@/commands/schema";
import type { ChangeSummary } from "@/commands/summary";
import { placeNew } from "@/layout/place";
import { tidyDiagram } from "@/layout/tidy";
import type { Diagram } from "@/model/schema";
import { commit, redo, startHistory, undo, type History } from "./history";
import { loopNote } from "./notes";

/** One undo step: the diagram after it, and where it came from. */
export interface Step {
  diagram: Diagram;
  /** Who made the step; the diagram as opened counts as "user". */
  source: Source;
  /** Links an AI step to the chat entries that produced it (spec §5). */
  changeSetId?: string;
  /** What the step changed, for highlighting it (spec §7); absent for the first step. */
  summary?: ChangeSummary;
}

/** A short message under the canvas: what an edit did to the loops, or why it failed. */
export interface EditorNote {
  /** Increases with every note, so the same text shown twice is still a new note. */
  id: number;
  text: string;
  tone: "info" | "error";
}

export interface EditorState {
  history: History<Step>;
  note: EditorNote | null;
  /**
   * Spec §3: while an AI reply is in flight the diagram is locked, waiting for that
   * reply's change set. Manual edits, undo and redo are ignored, and only the awaited
   * batch is applied: a reply that arrives after Stop (unlock) is dropped.
   */
  pending: string | null;
  /**
   * AI change sets thrown away for good: undone, then replaced by a new edit (which
   * clears redo). The chat stores their "undone" mark, since history is not saved.
   */
  discarded: string[];
}

export const isLocked = (s: EditorState): boolean => s.pending !== null;

/**
 * Everything that changes the diagram being edited. `now` is passed in, not read
 * from the clock, so the reducer stays pure (React may call it twice).
 */
export type EditorAction =
  | { type: "apply"; commands: Command[]; now: string; source?: Source; changeSetId?: string }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "note"; text: string; tone: EditorNote["tone"] }
  | { type: "dismissNote" }
  | { type: "lock"; changeSetId: string }
  | { type: "unlock" };

/** A problem found while opening (e.g. an unreadable saved diagram) starts as an error note. */
export function startEditor(d: Diagram, problem?: string): EditorState {
  return {
    history: startHistory<Step>({ diagram: d, source: "user" }),
    note: problem ? { id: 1, text: problem, tone: "error" } : null,
    pending: null,
    discarded: [],
  };
}

const withNote = (s: EditorState, text: string, tone: EditorNote["tone"]): EditorNote => ({
  id: (s.note?.id ?? 0) + 1,
  text,
  tone,
});

/**
 * Spec §7 placement: the AI never positions variables, so its new ones are placed
 * here, in the same undo step. A first draft (every variable is new, also when the
 * batch replaced the whole diagram) gets a full Tidy up; later batches place only the
 * new variables. Manual adds carry their own position.
 */
function placed(result: ApplyResult, source: Source): Diagram {
  const added = result.summary.variables.added;
  if (source !== "ai" || added.length === 0) return result.diagram;
  if (added.length === Object.keys(result.diagram.variables).length)
    return tidyDiagram(result.diagram, result.analysis);
  return placeNew(result.diagram, added);
}

const changeSets = (steps: Step[]) => steps.flatMap((step) => step.changeSetId ?? []);

/** AI change sets undone but still redoable (spec §5: their chat entries show as undone). */
export function undoneChangeSets(h: History<Step>): Set<string> {
  return new Set(changeSets(h.future));
}

/**
 * One applied batch is one undo step; a batch that changes nothing adds no step. A
 * manual edit that breaks, creates or retypes loops leaves a note; undo and redo clear
 * it. AI batches apply their valid part (spec §5); their result is told in the chat.
 */
export function editorReducer(s: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "apply": {
      const source = action.source ?? "user";
      if (source === "user" ? isLocked(s) : action.changeSetId !== s.pending || !s.pending)
        return s;
      const before = s.history.present.diagram;
      const result = applyBatch(before, action.commands, { source, now: action.now });
      if (source === "user" && result.rejected.length > 0)
        return { ...s, note: withNote(s, "That change could not be made.", "error") };
      if (!result.changed) return s;
      const step: Step = {
        diagram: placed(result, source),
        source,
        ...(action.changeSetId ? { changeSetId: action.changeSetId } : {}),
        summary: result.summary,
      };
      const dropped = changeSets(s.history.future).filter((id) => !s.discarded.includes(id));
      // AI changes are told in the chat; a note (e.g. from opening) stays as it was.
      const text = source === "user" ? loopNote(result.summary) : undefined;
      return {
        ...s,
        history: commit(s.history, step),
        note: text === undefined ? s.note : text ? withNote(s, text, "info") : null,
        discarded: dropped.length ? [...s.discarded, ...dropped] : s.discarded,
      };
    }
    case "undo":
    case "redo": {
      if (isLocked(s)) return s;
      const history = action.type === "undo" ? undo(s.history) : redo(s.history);
      return history === s.history ? s : { ...s, history, note: null };
    }
    case "note":
      return { ...s, note: withNote(s, action.text, action.tone) };
    case "dismissNote":
      return s.note ? { ...s, note: null } : s;
    case "lock":
      return { ...s, pending: action.changeSetId };
    case "unlock":
      return s.pending === null ? s : { ...s, pending: null };
  }
}
