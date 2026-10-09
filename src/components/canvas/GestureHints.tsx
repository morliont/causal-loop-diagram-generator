"use client";

import { useState } from "react";

const HIDDEN_KEY = "cld-gesture-hints-hidden";

/** Browser storage can be missing or blocked (private windows); the hints then just show. */
function readHidden(): boolean {
  try {
    return localStorage.getItem(HIDDEN_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * One line on how to work the canvas (first-run screen, spec §7): add, link, remove.
 * Closing it hides it in this browser for good.
 */
export function GestureHints() {
  const [hidden, setHidden] = useState(readHidden);
  if (hidden) return null;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(HIDDEN_KEY, "1");
    } catch {
      // Hidden for this visit only.
    }
  };
  return (
    <p className="cld-hints">
      <span>
        <span className="cld-hints-mouse">Double-click</span>
        <span className="cld-hints-touch">Double-tap</span> to add
      </span>
      <span>Drag a box&rsquo;s dot to link</span>
      <span>Select to edit or delete</span>
      <button type="button" onClick={hide} aria-label="Hide these tips">
        ×
      </button>
    </p>
  );
}
