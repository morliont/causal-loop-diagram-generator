"use client";

import { useEffect, useRef, useState } from "react";
import { savedDiagrams } from "@/store/browser";
import type { DiagramMeta } from "@/store/storage";

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/**
 * The diagram switcher (spec §7 drawer, first part): "New diagram" and the saved
 * diagrams, newest first. The open diagram is listed with its current title, also when
 * it has not been saved yet.
 */
export function DiagramMenu({
  current,
  canSave,
  onOpen,
  onNew,
}: {
  current: { id: string; title: string };
  /** False when this browser cannot save: a new diagram would lose this one. */
  canSave: boolean;
  onOpen: (id: string) => void;
  onNew: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<DiagramMeta[] | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    void savedDiagrams().then((list) => live && setSaved(list));
    const onPointerDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setOpen(false);
      toggle.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      live = false;
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const others = (saved ?? []).filter((m) => m.id !== current.id);
  const choose = (action: () => void) => {
    setOpen(false);
    action();
  };

  return (
    <div className="cld-menu" ref={root}>
      <button
        ref={toggle}
        type="button"
        aria-expanded={open}
        aria-controls="cld-diagram-menu"
        onClick={() => {
          setSaved(null);
          setOpen((o) => !o);
        }}
      >
        Diagrams <span aria-hidden>▾</span>
      </button>
      {open && (
        <div id="cld-diagram-menu" className="cld-menu-panel">
          <button
            type="button"
            className="cld-menu-new"
            onClick={() => canSave && choose(onNew)}
            aria-disabled={!canSave}
            title={
              canSave ? undefined : "This browser can't save, so the current diagram would be lost"
            }
          >
            + New diagram
          </button>
          <ul aria-label="Your diagrams">
            <li>
              <button type="button" aria-current="true" onClick={() => setOpen(false)}>
                <span className="cld-menu-title">{current.title}</span>
                <span className="cld-menu-meta">Open now</span>
              </button>
            </li>
            {others.map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => choose(() => onOpen(m.id))}>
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
