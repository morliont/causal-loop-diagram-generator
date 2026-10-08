"use client";

import { useEffect, useRef, useState } from "react";
import type { Diagram } from "@/model/schema";
import { listExamples, type Example } from "@/sample/examples";
import { savedDiagrams } from "@/store/browser";
import type { DiagramMeta } from "@/store/storage";

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export type DeleteResult = { removed: Diagram | null } | { problem: string };

export type MenuMessage = { text: string; tone: "error" | "info"; undo?: Diagram };

/**
 * Whether the menu is open and its message. Kept by the workspace, not the menu: deleting
 * the open diagram replaces the editor (and this menu), and the menu must stay open with
 * its "Deleted … Undo" message.
 */
export interface MenuState {
  open: boolean;
  message: MenuMessage | null;
}

/**
 * The diagram switcher (spec §7 drawer, first part): "New diagram" and the saved
 * diagrams, newest first, each with Duplicate and Delete. The open diagram is listed with
 * its current title, also when it has not been saved yet. Delete asks first and offers
 * Undo afterwards. Below them the examples, each opened as a new copy. A switch that
 * fails leaves the menu open with the reason.
 */
export function DiagramMenu({
  current,
  currentSaved,
  canSave,
  locked,
  onOpen,
  onNew,
  onDelete,
  onDuplicate,
  onExample,
  onRestore,
  state,
  onState,
}: {
  current: { id: string; title: string };
  /** False for a blank new diagram that is not stored yet. */
  currentSaved: boolean;
  /** False when this browser cannot save: a new diagram would lose this one. */
  canSave: boolean;
  /** True while an AI reply is in flight: the diagram cannot change underneath it. */
  locked: boolean;
  /** These resolve to a message when the action is not possible. */
  onOpen: (id: string) => Promise<string | null>;
  onNew: () => Promise<string | null>;
  onDelete: (id: string) => Promise<DeleteResult>;
  onDuplicate: (id: string) => Promise<string | null>;
  onExample: (key: string) => Promise<string | null>;
  onRestore: (d: Diagram) => Promise<string | null>;
  state: MenuState;
  onState: (update: (s: MenuState) => MenuState) => void;
}) {
  const { open, message } = state;
  const setMessage = (m: MenuMessage | null) => onState((s) => ({ ...s, message: m }));
  const [saved, setSaved] = useState<DiagramMeta[] | null>(null);
  const [examples, setExamples] = useState<Example[]>([]);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  // While an action runs, every other button waits (no opening a diagram being deleted).
  const [busy, setBusy] = useState(false);
  const cancelButton = useRef<HTMLButtonElement>(null);
  // The confirmation replaces the row, and with it the focused Delete button.
  useEffect(() => {
    if (confirming) cancelButton.current?.focus();
  }, [confirming]);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    void savedDiagrams().then((list) => live && setSaved(list));
    void listExamples().then((list) => live && setExamples(list));
    const onPointerDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) onState((s) => ({ ...s, open: false }));
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      live = false;
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, reload, onState]);

  const close = (refocus: boolean) => {
    onState(() => ({ open: false, message: null }));
    setConfirming(null);
    if (refocus) toggle.current?.focus();
  };
  /** Runs one action at a time, so nothing else happens to the diagrams meanwhile. */
  const exclusive = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };
  const run = (action: () => Promise<string | null>) =>
    exclusive(async () => {
      const problem = await action();
      // On success the editor is replaced and the workspace moves focus to the toggle.
      if (problem) setMessage({ text: problem, tone: "error" });
    });
  const remove = (id: string, title: string) =>
    exclusive(async () => {
      const result = await onDelete(id);
      setConfirming(null);
      if ("problem" in result) setMessage({ text: result.problem, tone: "error" });
      else
        setMessage({
          text: `Deleted “${title}”.`,
          tone: "info",
          ...(result.removed ? { undo: result.removed } : {}),
        });
      setReload((n) => n + 1);
      toggle.current?.focus();
    });
  const undoDelete = (d: Diagram) =>
    exclusive(async () => {
      const problem = await onRestore(d);
      setMessage(
        problem
          ? { text: problem, tone: "error" }
          : { text: `Restored “${d.title}”.`, tone: "info" },
      );
      setReload((n) => n + 1);
      toggle.current?.focus();
    });
  const cancelDelete = () => {
    setConfirming(null);
    toggle.current?.focus();
  };

  const listed = saved ?? [];
  const others = listed.filter((m) => m.id !== current.id);
  const blocked = locked ? "Wait until the reply is finished." : null;
  const newBlocked = !canSave ? "This browser can't save, so this diagram would be lost." : blocked;

  /** One diagram: open it (or close the menu for the open one), copy it, delete it. */
  const row = (id: string, title: string, meta: string, isCurrent: boolean, manageable: boolean) =>
    confirming === id ? (
      <li key={id} className="cld-menu-confirm">
        <span>{busy ? `Deleting “${title}”…` : `Delete “${title}”?`}</span>
        <button
          type="button"
          className="cld-menu-danger"
          aria-disabled={busy}
          onClick={() => void remove(id, title)}
        >
          Delete
        </button>
        <button ref={cancelButton} type="button" aria-disabled={busy} onClick={cancelDelete}>
          Cancel
        </button>
      </li>
    ) : (
      <li key={id} className="cld-menu-row">
        <button
          type="button"
          className="cld-menu-open"
          aria-current={isCurrent ? "true" : undefined}
          aria-disabled={!isCurrent && (blocked !== null || busy)}
          onClick={() => (isCurrent ? close(true) : blocked === null && void run(() => onOpen(id)))}
        >
          <span className="cld-menu-title">{title}</span>
          <span className="cld-menu-meta">{meta}</span>
        </button>
        {manageable && blocked === null && !busy && (
          <span className="cld-menu-actions">
            <button
              type="button"
              aria-label={`Duplicate “${title}”`}
              onClick={() => void run(() => onDuplicate(id))}
            >
              Duplicate
            </button>
            <button
              type="button"
              aria-label={`Delete “${title}”`}
              onClick={() => setConfirming(id)}
            >
              Delete
            </button>
          </span>
        )}
      </li>
    );

  return (
    <div
      className="cld-menu"
      ref={root}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.preventDefault();
        if (confirming) cancelDelete();
        else close(true);
      }}
      onBlur={(e) => {
        // Only when focus moves somewhere else: a focused button that disappears (the row
        // swapped for its confirmation, the editor replaced) must not close the menu.
        const to = e.relatedTarget as Node | null;
        if (open && to && !root.current?.contains(to)) close(false);
      }}
    >
      <button
        ref={toggle}
        type="button"
        aria-expanded={open}
        aria-controls={open ? "cld-diagram-menu" : undefined}
        onClick={() => {
          if (open) return close(false);
          setSaved(null);
          onState(() => ({ open: true, message: null }));
        }}
      >
        Diagrams <span aria-hidden>▾</span>
      </button>
      {open && (
        <div id="cld-diagram-menu" className="cld-menu-panel">
          <button
            type="button"
            className="cld-menu-new"
            aria-disabled={newBlocked !== null || busy}
            aria-describedby={newBlocked ? "cld-menu-new-why" : undefined}
            onClick={() => newBlocked === null && void run(onNew)}
          >
            + New diagram
            {newBlocked && (
              <span id="cld-menu-new-why" className="cld-menu-meta">
                {newBlocked}
              </span>
            )}
          </button>
          {message && (
            <p
              className="cld-menu-message"
              data-tone={message.tone}
              role={message.tone === "error" ? "alert" : "status"}
            >
              {message.text}
              {message.undo && (
                <button type="button" onClick={() => void undoDelete(message.undo!)}>
                  Undo
                </button>
              )}
            </p>
          )}
          <ul aria-label="Your diagrams">
            {row(current.id, current.title, "Open now", true, currentSaved && canSave)}
            {others.map((m) =>
              row(m.id, m.title, `Saved ${when.format(new Date(m.updatedAt))}`, false, true),
            )}
          </ul>
          {saved === null && <p className="cld-menu-meta">Loading…</p>}
          {examples.length > 0 && (
            <>
              <h2 id="cld-menu-examples" className="cld-menu-heading">
                Examples <span className="cld-menu-meta">· opens a copy to change</span>
              </h2>
              <ul aria-labelledby="cld-menu-examples">
                {examples.map((e) => (
                  <li key={e.key}>
                    <button
                      type="button"
                      className="cld-menu-open"
                      aria-disabled={blocked !== null || busy}
                      onClick={() => blocked === null && void run(() => onExample(e.key))}
                    >
                      <span className="cld-menu-title">{e.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
