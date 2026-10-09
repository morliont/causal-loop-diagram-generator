"use client";

import { useState } from "react";
import {
  FEEDBACK_FORM,
  deviceKind,
  feedbackUrl,
  openFeedback,
  type FeedbackContext,
} from "@/feedback/tally";

/**
 * "Feedback": the Tally form as a popup over the diagram, with the open diagram's title
 * and the kind of device sent along. A link underneath, so when Tally cannot load (offline,
 * an ad blocker) the form still opens in a new tab.
 */
export function FeedbackButton({ diagramTitle }: { diagramTitle: string }) {
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);
  const context = (): FeedbackContext => ({
    diagram: diagramTitle,
    device: deviceKind(window.innerWidth, matchMedia("(pointer: coarse)").matches),
  });

  return (
    <a
      className="cld-feedback"
      href={`https://tally.so/r/${FEEDBACK_FORM}`}
      target="_blank"
      rel="noopener"
      aria-busy={opening}
      onClick={(e) => {
        // After a failure the link simply opens the form in a new tab.
        if (failed || e.metaKey || e.ctrlKey || e.shiftKey) {
          e.currentTarget.href = feedbackUrl(context());
          return;
        }
        e.preventDefault();
        if (opening) return;
        setOpening(true);
        openFeedback(context())
          .catch(() => setFailed(true))
          .finally(() => setOpening(false));
      }}
    >
      {opening ? "Opening…" : failed ? "Feedback (opens a new tab)" : "Feedback"}
    </a>
  );
}
