import { applyBatch } from "@/commands/apply";
import type { Command } from "@/commands/schema";
import type { Diagram } from "@/model/schema";
import { commit, redo, startHistory, undo, type History } from "./history";
import { loopNote } from "./notes";

/** A short message under the canvas: what an edit did to the loops, or why it failed. */
export interface EditorNote {
  /** Increases with every note, so the same text shown twice is still a new note. */
  id: number;
  text: string;
  tone: "info" | "error";
}

export interface EditorState {
  history: History;
  note: EditorNote | null;
}

/**
 * Everything that changes the diagram being edited. `now` is passed in, not read
 * from the clock, so the reducer stays pure (React may call it twice).
 */
export type EditorAction =
  | { type: "apply"; commands: Command[]; now: string }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "note"; text: string; tone: EditorNote["tone"] }
  | { type: "dismissNote" };

/** A problem found while opening (e.g. an unreadable saved diagram) starts as an error note. */
export function startEditor(d: Diagram, problem?: string): EditorState {
  return {
    history: startHistory(d),
    note: problem ? { id: 1, text: problem, tone: "error" } : null,
  };
}

const withNote = (s: EditorState, text: string, tone: EditorNote["tone"]): EditorNote => ({
  id: (s.note?.id ?? 0) + 1,
  text,
  tone,
});

/**
 * One applied batch is one undo step; a batch that changes nothing adds no step. An
 * edit that breaks, creates or retypes loops leaves a note; undo and redo clear it.
 */
export function editorReducer(s: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "apply": {
      const result = applyBatch(s.history.present, action.commands, {
        source: "user",
        now: action.now,
      });
      if (result.rejected.length > 0)
        return { ...s, note: withNote(s, "That change could not be made.", "error") };
      if (!result.changed) return s;
      const text = loopNote(result.summary);
      return {
        history: commit(s.history, result.diagram),
        note: text ? withNote(s, text, "info") : null,
      };
    }
    case "undo":
    case "redo": {
      const history = action.type === "undo" ? undo(s.history) : redo(s.history);
      return history === s.history ? s : { history, note: null };
    }
    case "note":
      return { ...s, note: withNote(s, action.text, action.tone) };
    case "dismissNote":
      return s.note ? { ...s, note: null } : s;
  }
}
