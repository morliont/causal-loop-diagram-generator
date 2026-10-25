"use client";

import { useState } from "react";

/** A read-only value with a Copy button, for text the person pastes elsewhere. */
export function CopyField({ value, label }: { value: string; label: string }) {
  const [message, setMessage] = useState<string | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setMessage("Copied.");
    } catch {
      setMessage("Could not copy. Select the text and copy it yourself.");
    }
  };
  return (
    <div className="cld-copyfield">
      <div className="cld-copyfield-row">
        <code aria-label={label}>{value}</code>
        <button type="button" onClick={() => void copy()}>
          Copy
        </button>
      </div>
      <p role="status" className="cld-copyfield-message">
        {message}
      </p>
    </div>
  );
}
