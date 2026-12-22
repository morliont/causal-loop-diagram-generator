"use client";

import { useState } from "react";
import type { LabelledLoop } from "@/analysis/numbering";
import { DELAY_NOTE } from "@/canvas/hover";

interface Props {
  loops: LabelledLoop[];
  complete: boolean;
  /**
   * The behavior line for this structure (#68, #70): plain words about the diagram's own
   * variables, from the pattern library. Absent when the shape says nothing useful.
   */
  coaching?: string;
  /** Some link has a delay: explain the mark. */
  hasDelays: boolean;
  names: Map<string, string>;
  active: string | null;
  pinned: string | null;
  onHover: (key: string | null) => void;
  onTogglePin: (key: string) => void;
  /** Starts folded, e.g. on a narrow canvas where the open list would cover the diagram. */
  startCollapsed?: boolean;
}

/** Collapsible list of all loops; hover highlights a loop, click keeps it highlighted. */
export function LoopLegend({
  loops,
  complete,
  coaching,
  hasDelays,
  names,
  active,
  pinned,
  onHover,
  onTogglePin,
  startCollapsed = false,
}: Props) {
  const [open, setOpen] = useState(!startCollapsed);
  return (
    <aside className="cld-legend" aria-label="Loops">
      <button
        type="button"
        className="cld-legend-toggle"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        Loops <span className="cld-legend-count">{loops.length}</span>
        <span aria-hidden>{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        <>
          {coaching && <p className="cld-legend-behavior">{coaching}</p>}
          {loops.length === 0 && <p className="cld-legend-empty">No loops yet.</p>}
          <ul>
            {loops.map((loop) => (
              <li key={loop.key}>
                <button
                  type="button"
                  data-type={loop.type}
                  data-active={loop.key === active || undefined}
                  aria-pressed={loop.key === pinned}
                  onMouseEnter={() => onHover(loop.key)}
                  onMouseLeave={() => onHover(null)}
                  onFocus={() => onHover(loop.key)}
                  onBlur={() => onHover(null)}
                  onClick={() => onTogglePin(loop.key)}
                >
                  <span className="cld-legend-label">{loop.label}</span>
                  <span className="cld-legend-text">
                    <strong>
                      {loop.name ?? (loop.type === "R" ? "Reinforcing loop" : "Balancing loop")}
                    </strong>
                    <small>
                      {loop.type === "R" ? "Reinforcing" : "Balancing"} ·{" "}
                      {loop.variables.map((id) => names.get(id) ?? id).join(" → ")}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <p className="cld-legend-hint">Hover or click a box, sign or loop for details.</p>
          {hasDelays && <p className="cld-legend-hint">{DELAY_NOTE}</p>}
          {!complete && (
            <p className="cld-legend-partial">Partially analysed — this diagram is very dense.</p>
          )}
        </>
      )}
    </aside>
  );
}
