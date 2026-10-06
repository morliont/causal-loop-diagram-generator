"use client";

import { useCallback, useEffect, useReducer, useSyncExternalStore } from "react";
import type { Command } from "@/commands/schema";
import { DiagramCanvas } from "@/components/canvas/DiagramCanvas";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { editorReducer } from "@/store/editor";
import { canRedo, canUndo, startHistory } from "@/store/history";

const noSubscribe = () => () => {};
/** Apple keyboards show ⌘; the server renders Ctrl and the browser corrects it after hydration. */
const useIsMac = () =>
  useSyncExternalStore(
    noSubscribe,
    () => /Mac|iPhone|iPad/.test(navigator.platform),
    () => false,
  );

/** True while the user is typing, where Cmd/Ctrl+Z must undo text instead. */
function isTextField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

/** Holds the diagram being edited and its undo history. Nothing is saved yet. */
export function Workspace() {
  const [history, dispatch] = useReducer(editorReducer, undefined, () =>
    startHistory(buildSampleDiagram()),
  );
  const diagram = history.present;

  const onCommands = useCallback((commands: Command[]) => {
    dispatch({ type: "apply", commands, now: new Date().toISOString() });
  }, []);

  // Spec §7: Cmd/Ctrl+Z undoes, Cmd/Ctrl+Shift+Z redoes.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== "z") return;
      if (isTextField(e.target)) return;
      e.preventDefault();
      dispatch({ type: e.shiftKey ? "redo" : "undo" });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const isMac = useIsMac();
  const mod = isMac ? "⌘" : "Ctrl+";
  return (
    <main className="flex h-dvh flex-col">
      <header className="cld-header">
        <h1>{diagram.title}</h1>
        <p>Sample diagram · changes are not saved yet</p>
        <div className="cld-toolbar" role="toolbar" aria-label="Diagram">
          <button
            type="button"
            onClick={() => dispatch({ type: "undo" })}
            disabled={!canUndo(history)}
            title={`Undo (${mod}Z)`}
          >
            Undo
          </button>
          <button
            type="button"
            onClick={() => dispatch({ type: "redo" })}
            disabled={!canRedo(history)}
            title={`Redo (${mod}${isMac ? "⇧Z" : "Shift+Z"})`}
          >
            Redo
          </button>
        </div>
      </header>
      <div className="min-h-0 flex-1">
        <DiagramCanvas diagram={diagram} onCommands={onCommands} />
      </div>
    </main>
  );
}
