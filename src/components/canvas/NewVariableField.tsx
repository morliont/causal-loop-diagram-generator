"use client";

import { useId, useRef, useState } from "react";
import type { Point } from "@/layout/grid";

/**
 * Spec §7: the name field that appears where the user double-clicked empty canvas.
 * Enter or leaving the field adds the variable; an empty name or Escape cancels; a
 * refused name keeps the field open with the reason.
 */
export function NewVariableField({
  at,
  onSubmit,
  onCancel,
}: {
  /** Centre of the field, in the canvas's pixel coordinates. */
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

  const submit = () => {
    if (done.current) return;
    const message = onSubmit(text);
    setError(message);
    if (!message) done.current = true;
  };

  return (
    <div className="cld-new-variable" style={{ left: at.x, top: at.y }}>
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
        onBlur={submit}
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
