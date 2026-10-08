"use client";

import { useEffect, useRef, useState } from "react";
import { savedDiagrams } from "@/store/browser";
import type { DiagramMeta } from "@/store/storage";

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/**
 * The diagram switcher (spec §7 drawer, first part): "New diagram" and the saved
 * diagrams, newest first. The open diagram is listed with its current title, also when
 * it has not been saved yet. A switch that fails leaves the menu open with the reason.
 */
export function DiagramMenu({
  current,
  canSave,
  locked,
  onOpen,
  onNew,
}: {
  current: { id: string; title: string };
  /** False when this browser cannot save: a new diagram would lose this one. */
  canSave: boolean;
  /** True while an AI reply is in flight: the diagram cannot change underneath it. */
  locked: boolean;
  /** Resolve to a message when the switch is not possible. */
  onOpen: (id: string) => Promise<string | null>;
  onNew: () => Promise<string | null>;
}) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<DiagramMeta[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    void savedDiagrams().then((list) => live && setSaved(list));
    const onPointerDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      live = false;
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  const close = (refocus: boolean) => {
    setOpen(false);
    setMessage(null);
    if (refocus) toggle.current?.focus();
  };
  const run = async (action: () => Promise<string | null>) => {
    const problem = await action();
    // On success the editor is replaced and the workspace moves focus to this button.
    if (problem) setMessage(problem);
  };

  const others = (saved ?? []).filter((m) => m.id !== current.id);
  const newBlocked = !canSave
    ? "This browser can't save, so this diagram would be lost."
    : locked
      ? "Wait until the reply is finished."
      : null;

  return (
    <div
      className="cld-menu"
      ref={root}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.preventDefault();
        close(true);
      }}
      onBlur={(e) => {
        if (open && !root.current?.contains(e.relatedTarget as Node | null)) close(false);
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
          setMessage(null);
          setOpen(true);
        }}
      >
        Diagrams <span aria-hidden>▾</span>
      </button>
      {open && (
        <div id="cld-diagram-menu" className="cld-menu-panel">
          <button
            type="button"
            className="cld-menu-new"
            aria-disabled={newBlocked !== null}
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
            <p className="cld-menu-message" role="alert">
              {message}
            </p>
          )}
          <ul aria-label="Your diagrams">
            <li>
              <button type="button" aria-current="true" onClick={() => close(true)}>
                <span className="cld-menu-title">{current.title}</span>
                <span className="cld-menu-meta">Open now</span>
              </button>
            </li>
            {others.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  aria-disabled={locked}
                  onClick={() => !locked && void run(() => onOpen(m.id))}
                >
                  <span className="cld-menu-title">{m.title}</span>
                  <span className="cld-menu-meta">Saved {when.format(new Date(m.updatedAt))}</span>
                </button>
              </li>
            ))}
          </ul>
          {saved === null && <p className="cld-menu-meta">Loading…</p>}
        </div>
      )}
    </div>
  );
}
