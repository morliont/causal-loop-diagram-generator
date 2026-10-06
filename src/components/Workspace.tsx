"use client";

import { useCallback, useEffect, useReducer, useState, useSyncExternalStore } from "react";
import type { Command } from "@/commands/schema";
import { DiagramCanvas } from "@/components/canvas/DiagramCanvas";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { editorReducer, startEditor, type EditorNote } from "@/store/editor";
import { canRedo, canUndo } from "@/store/history";
import { hasUnsavedText, historyShortcut } from "@/store/shortcuts";

const noSubscribe = () => () => {};
/** Apple keyboards show ⌘; the server renders Ctrl and the browser corrects it after hydration. */
const useIsMac = () =>
  useSyncExternalStore(
    noSubscribe,
    () => /Mac|iPhone|iPad/.test(navigator.platform),
    () => false,
  );

/** Holds the diagram being edited and its undo history. Nothing is saved yet. */
export function Workspace() {
  const [{ history, note }, dispatch] = useReducer(editorReducer, undefined, () =>
    startEditor(buildSampleDiagram()),
  );
  const diagram = history.present;
  // Undo waits while a box is being dragged: the drop would otherwise land on the
  // undone diagram and wipe out the redo step that was just created.
  const [dragging, setDragging] = useState(false);
  const undoable = canUndo(history) && !dragging;
  const redoable = canRedo(history) && !dragging;

  const onCommands = useCallback((commands: Command[]) => {
    dispatch({ type: "apply", commands, now: new Date().toISOString() });
  }, []);
  const onNote = useCallback((text: string, tone: EditorNote["tone"]) => {
    dispatch({ type: "note", text, tone });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const action = historyShortcut(e);
      if (!action || e.defaultPrevented || hasUnsavedText(e.target)) return;
      e.preventDefault();
      if (!dragging) dispatch({ type: action });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dragging]);

  const isMac = useIsMac();
  const mod = isMac ? "⌘" : "Ctrl+";
  return (
    <main className="flex h-dvh flex-col">
      <header className="cld-header">
        <h1>{diagram.title}</h1>
        <p>Sample diagram · changes are not saved yet</p>
        {/* aria-disabled rather than disabled: the button keeps focus at the end of history. */}
        <div className="cld-toolbar" role="group" aria-label="History">
          <button
            type="button"
            // Keep focus where it is: a blur would save unsaved inspector text as a new
            // step, which this click would then undo instead of the intended one.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => undoable && dispatch({ type: "undo" })}
            aria-disabled={!undoable}
            title={`Undo (${mod}Z)`}
          >
            Undo
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => redoable && dispatch({ type: "redo" })}
            aria-disabled={!redoable}
            title={`Redo (${mod}${isMac ? "⇧Z" : "Shift+Z"})`}
          >
            Redo
          </button>
        </div>
      </header>
      <div className="relative min-h-0 flex-1">
        <DiagramCanvas
          diagram={diagram}
          onCommands={onCommands}
          onNote={onNote}
          onDraggingChange={setDragging}
        />
        {/* Spec §7 loop notes: what the last edit did to the loops, or why it failed. */}
        <div className="cld-note-region" role="status" aria-live="polite">
          {note && (
            <div key={note.id} className="cld-note" data-tone={note.tone}>
              <span>{note.text}</span>
              {note.tone === "info" && undoable && (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => dispatch({ type: "undo" })}
                >
                  Undo
                </button>
              )}
              <button
                type="button"
                className="cld-note-close"
                onClick={() => dispatch({ type: "dismissNote" })}
                aria-label="Dismiss"
              >
                ×
              </button>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
