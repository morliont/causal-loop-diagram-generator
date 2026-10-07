"use client";

import { useViewport } from "@xyflow/react";
import { useId, useRef, useState } from "react";
import type { Point } from "@/layout/grid";

/**
 * Spec §7: the name field that appears where the user double-clicked empty canvas.
 * Enter adds the variable or shows why the name is refused; leaving the field adds it
 * or, if refused, discards it; an empty name or Escape cancels.
 */
export function NewVariableField({
  at,
  onSubmit,
  onCancel,
}: {
  /** Centre of the field, in flow coordinates (it follows pans and zooms). */
  at: Point;
  /** Returns an error message, or null when the variable was added (or cancelled). */
  onSubmit: (raw: string) => string | null;
  onCancel: () => void;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Escape blurs the field; the blur that follows must not submit the text.
  const done = useRef(false);
  // Rendered inside React Flow, so the viewport is at hand; the field keeps screen size.
  const { x, y, zoom } = useViewport();

  const submit = () => {
    if (done.current) return;
    const message = onSubmit(text);
    setError(message);
    if (!message) done.current = true;
  };

  return (
    <div className="cld-new-variable" style={{ left: x + at.x * zoom, top: y + at.y * zoom }}>
      <label htmlFor={id} className="sr-only">
        New variable name
      </label>
      <input
        id={id}
        autoFocus
        value={text}
        placeholder="New variable"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => setText(e.target.value)}
        // Leaving the field adds the variable; a refused name is discarded (as in the
        // inspector), so no field is left open without focus.
        onBlur={() => {
          if (done.current) return;
          const message = onSubmit(text);
          done.current = true;
          if (message) onCancel();
        }}
        onKeyDown={(e) => {
          const composing = e.nativeEvent.isComposing || e.keyCode === 229;
          if (e.key === "Enter" && !composing) {
            e.preventDefault();
            submit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            done.current = true;
            onCancel();
          }
        }}
      />
      {error && (
        <p id={`${id}-error`} className="cld-field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
