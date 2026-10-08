"use client";

import { useEffect, useRef, useState } from "react";
import { downloadPng, downloadSvg } from "@/export/download";
import type { Diagram } from "@/model/schema";

/** Spec §8 export: the open diagram as a picture, PNG for documents and slides, SVG to edit. */
export function ExportMenu({ diagram }: { diagram: Diagram }) {
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const close = (refocus: boolean) => {
    setOpen(false);
    setProblem(null);
    if (refocus) toggle.current?.focus();
  };
  const png = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await downloadPng(diagram);
      close(true);
    } catch {
      setProblem("This browser could not make the image. Try the SVG instead.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="cld-menu cld-menu-export"
      ref={root}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.preventDefault();
        close(true);
      }}
      onBlur={(e) => {
        const to = e.relatedTarget as Node | null;
        if (open && to && !root.current?.contains(to)) close(false);
      }}
    >
      <button
        ref={toggle}
        type="button"
        aria-expanded={open}
        aria-controls={open ? "cld-export-menu" : undefined}
        onClick={() => (open ? close(false) : setOpen(true))}
      >
        Export <span aria-hidden>▾</span>
      </button>
      {open && (
        <div id="cld-export-menu" className="cld-menu-panel cld-menu-panel-small">
          <ul aria-label="Export">
            <li>
              <button
                type="button"
                className="cld-menu-open"
                aria-disabled={busy}
                aria-busy={busy}
                onClick={() => void png()}
              >
                <span className="cld-menu-title">PNG image</span>
                <span className="cld-menu-meta">For documents and slides</span>
              </button>
            </li>
            <li>
              <button
                type="button"
                className="cld-menu-open"
                onClick={() => {
                  downloadSvg(diagram);
                  close(true);
                }}
              >
                <span className="cld-menu-title">SVG image</span>
                <span className="cld-menu-meta">Sharp at any size; can be edited</span>
              </button>
            </li>
          </ul>
          {problem && (
            <p className="cld-menu-message" data-tone="error" role="alert">
              {problem}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
