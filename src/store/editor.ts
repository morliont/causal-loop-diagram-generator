import { applyBatch } from "@/commands/apply";
import type { Command } from "@/commands/schema";
import { commit, redo, undo, type History } from "./history";

/**
 * Everything that changes the diagram being edited. `now` is passed in, not read
 * from the clock, so the reducer stays pure (React may call it twice).
 */
export type EditorAction =
  { type: "apply"; commands: Command[]; now: string } | { type: "undo" } | { type: "redo" };

/** One applied batch is one undo step; a batch that changes nothing adds no step. */
export function editorReducer(h: History, action: EditorAction): History {
  switch (action.type) {
    case "apply": {
      const result = applyBatch(h.present, action.commands, { source: "user", now: action.now });
      return result.changed ? commit(h, result.diagram) : h;
    }
    case "undo":
      return undo(h);
    case "redo":
      return redo(h);
  }
}
