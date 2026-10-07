/** The parts of a KeyboardEvent the shortcuts look at. */
export type ShortcutKeys = Pick<
  KeyboardEvent,
  "key" | "code" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey"
>;

/**
 * Spec §7: Cmd/Ctrl+Z undoes, Cmd/Ctrl+Shift+Z redoes; Ctrl+Y also redoes, as on
 * Windows. The printed letter decides on Latin layouts (on AZERTY the Z key sits where
 * QWERTY has W, so Cmd+W must stay "close tab"). Only on other scripts, e.g. Cyrillic,
 * does the physical key position (`code`) decide.
 */
export function historyShortcut(e: ShortcutKeys): "undo" | "redo" | null {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return null;
  const key = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : codeLetter(e.code);
  if (key === "z") return e.shiftKey ? "redo" : "undo";
  if (key === "y" && e.ctrlKey && !e.shiftKey) return "redo";
  return null;
}

/** "KeyZ" → "z"; anything else → null. */
const codeLetter = (code: string) => (/^Key[A-Z]$/.test(code) ? code.slice(3).toLowerCase() : null);

/** True while the user is typing, where Cmd/Ctrl+Z must undo text instead. */
export function isTextField(target: EventTarget | null): boolean {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return !NOT_TEXT_INPUTS.has(target.type);
  return target.isContentEditable || ["TEXTAREA", "SELECT"].includes(target.tagName);
}

const NOT_TEXT_INPUTS = new Set([
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "range",
  "color",
]);

/**
 * Cmd/Ctrl+Z belongs to the text field while it holds unsaved text (marked with
 * data-dirty, or any other text field); otherwise it undoes the last diagram edit.
 */
export function hasUnsavedText(target: EventTarget | null): boolean {
  if (!isTextField(target)) return false;
  const dirty = (target as HTMLElement).dataset.dirty;
  return (target as HTMLElement).closest(".cld-field") ? dirty !== undefined : true;
}
