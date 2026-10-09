/** The feedback form on Tally (https://tally.so/r/7RBqK6). */
export const FEEDBACK_FORM = "7RBqK6";
const EMBED_SCRIPT = "https://tally.so/widgets/embed.js";

/** Sent with each reply as hidden fields, so the reply comes with its context. */
export interface FeedbackContext {
  diagram: string;
  device: "phone" | "tablet" | "computer";
}

/** The kind of device, from the screen width and whether it is touched. */
export function deviceKind(width: number, coarsePointer: boolean): FeedbackContext["device"] {
  if (!coarsePointer) return "computer";
  return width < 640 ? "phone" : "tablet";
}

/** The form as its own page, with the context filled in: for when the popup cannot open. */
export function feedbackUrl(context: FeedbackContext): string {
  const params = new URLSearchParams({ diagram: context.diagram, device: context.device });
  return `https://tally.so/r/${FEEDBACK_FORM}?${params}`;
}

interface TallyWidget {
  openPopup(
    formId: string,
    options: {
      /** "default" is a small popup in the bottom-right corner; "modal" sits in the middle. */
      layout: "default" | "modal";
      width?: number;
      hideTitle?: boolean;
      emoji?: { text: string; animation: "wave" | "none" };
      autoClose: number;
      hiddenFields: Record<string, string>;
    },
  ): void;
}
declare global {
  interface Window {
    Tally?: TallyWidget;
  }
}

let loading: Promise<TallyWidget> | null = null;

/**
 * Tally's popup script, loaded only on the first click, so visitors who never give
 * feedback never load anything from Tally. Fails after a few seconds (offline, blocked).
 */
function loadTally(): Promise<TallyWidget> {
  if (window.Tally) return Promise.resolve(window.Tally);
  loading ??= new Promise<TallyWidget>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = EMBED_SCRIPT;
    script.async = true;
    const timer = setTimeout(() => reject(new Error("Tally took too long")), 8000);
    script.onload = () => {
      clearTimeout(timer);
      if (window.Tally) resolve(window.Tally);
      else reject(new Error("Tally did not load"));
    };
    script.onerror = () => {
      clearTimeout(timer);
      reject(new Error("Tally could not load"));
    };
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    loading = null; // A later click tries again.
    throw error;
  });
  return loading;
}

/**
 * Opens the form in the bottom-right corner, over the page; rejects when Tally cannot
 * load. The same options as Tally's data-tally-* attributes, given on the click instead.
 */
export async function openFeedback(context: FeedbackContext): Promise<void> {
  const tally = await loadTally();
  tally.openPopup(FEEDBACK_FORM, {
    layout: "default",
    width: 376,
    hideTitle: true,
    emoji: { text: "👋", animation: "wave" },
    autoClose: 3000,
    hiddenFields: { diagram: context.diagram, device: context.device },
  });
}
