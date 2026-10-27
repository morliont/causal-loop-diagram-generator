import { findLoops } from "@/analysis/loops";
import { labelLoops } from "@/analysis/numbering";
import { changeLine } from "@/agent/encode";
import { applyBatch, type Source } from "@/commands/apply";
import type { Command } from "@/commands/schema";
import { summarize, type ChangeSummary } from "@/commands/summary";
import { placeBatch } from "@/layout/placeBatch";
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
  /**
   * A newer server version of a shared diagram (spec §6.3), taken as one AI step.
   * `changeSetId` is passed in, like `now`, so the reducer stays pure.
   */
  | { type: "loadRemote"; diagram: Diagram; label: "chat" | "elsewhere"; changeSetId: string }
  /** Tidy up (spec §7): every variable laid out again and every bend reset, as one step. */
  | { type: "tidy"; now: string }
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
        diagram: source === "ai" ? placeBatch(result) : result.diagram,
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
    case "loadRemote": {
      if (isLocked(s)) return s;
      const before = s.history.present.diagram;
      const after = action.diagram;
      const summary = summarize(
        before,
        after,
        labelLoops(before, findLoops(before)),
        labelLoops(after, findLoops(after)),
      );
      const line = changeLine(summary, [], []);
      // A revision that changed nothing countable (e.g. positions only) is still loaded.
      const counts = line === "No changes." ? "layout" : line.split("\n").join(" · ");
      const source = action.label === "chat" ? "from the chat" : "elsewhere";
      const step: Step = { diagram: after, source: "ai", changeSetId: action.changeSetId, summary };
      const dropped = changeSets(s.history.future).filter((id) => !s.discarded.includes(id));
      return {
        ...s,
        history: commit(s.history, step),
        discarded: dropped.length ? [...s.discarded, ...dropped] : s.discarded,
        note: withNote(s, `Updated ${source}: ${counts}`, "info"),
      };
    }
    case "tidy": {
      if (isLocked(s)) return s;
      const before = s.history.present.diagram;
      const tidied = tidyDiagram(before, findLoops(before));
      // Already tidy: no step, so undo does not land on an identical diagram.
      if (JSON.stringify(tidied) === JSON.stringify(before)) return s;
      const step: Step = { diagram: { ...tidied, updatedAt: action.now }, source: "user" };
      const dropped = changeSets(s.history.future).filter((id) => !s.discarded.includes(id));
      return {
        ...s,
        history: commit(s.history, step),
        note: withNote(s, "Tidied up the layout.", "info"),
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
