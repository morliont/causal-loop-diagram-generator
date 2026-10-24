"use client";

import { useEffect, useRef, useState } from "react";
import { shareHost, shareLink, sharePopoverText } from "@/store/sharedOpen";

/**
 * Spec §6.5: the "Shared" pill in the header, with what sharing means, a way to copy the
 * link, and a way to remove the diagram from the server (the local copy stays).
 */
export function SharedMarker({
  sharedId,
  origin,
  onRemove,
}: {
  sharedId: string;
  /** The public origin of this site (PUBLIC_BASE_URL); this page's own when it is unset. */
  origin: string | undefined;
  /** Deletes the server copy; true when it is gone. */
  onRemove: () => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "info" | "error" } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (confirming) cancel.current?.focus();
  }, [confirming]);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) close(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function close(refocus: boolean) {
    setOpen(false);
    setConfirming(false);
    setMessage(null);
    if (refocus) toggle.current?.focus();
  }
  const where = origin ?? window.location.origin;
  const link = shareLink(where, sharedId);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setMessage({ text: "Link copied.", tone: "info" });
    } catch {
      setMessage({ text: `Could not copy. The link is ${link}`, tone: "error" });
    }
  };
  const remove = async () => {
    if (busy) return;
    setBusy(true);
    try {
      // On success the marker is replaced by the editor, so there is nothing more to do.
      if (!(await onRemove())) {
        setConfirming(false);
        setMessage({ text: "Could not remove it from the server. Try again.", tone: "error" });
        toggle.current?.focus();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="cld-menu cld-shared"
      ref={root}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.preventDefault();
        if (confirming) {
          setConfirming(false);
          toggle.current?.focus();
        } else close(true);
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
        aria-controls={open ? "cld-shared-menu" : undefined}
        onClick={() => (open ? close(false) : setOpen(true))}
      >
        Shared
      </button>
      {open && (
        <div id="cld-shared-menu" className="cld-menu-panel cld-shared-panel">
          <p className="cld-shared-text">{sharePopoverText(shareHost(where))}</p>
          {message && (
            <p
              className="cld-menu-message"
              data-tone={message.tone}
              role={message.tone === "error" ? "alert" : "status"}
            >
              {message.text}
            </p>
          )}
          {confirming ? (
            <div className="cld-menu-confirm">
              <span>
                {busy ? "Removing…" : "Remove from the server? It stays in this browser."}
              </span>
              <button
                type="button"
                className="cld-menu-danger"
                aria-disabled={busy}
                onClick={() => void remove()}
              >
                Remove
              </button>
              <button
                ref={cancel}
                type="button"
                aria-disabled={busy}
                onClick={() => !busy && setConfirming(false)}
              >
                Cancel
              </button>
            </div>
          ) : (
            <div className="cld-shared-actions">
              <button type="button" onClick={() => void copy()}>
                Copy link
              </button>
              <button type="button" onClick={() => setConfirming(true)}>
                Remove from server
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
