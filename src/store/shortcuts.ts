/** The parts of a KeyboardEvent the shortcuts look at. */
export type ShortcutKeys = Pick<
  KeyboardEvent,
  "key" | "code" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey"
>;

/**
 * Spec §7: Cmd/Ctrl+Z undoes, Cmd/Ctrl+Shift+Z redoes; Ctrl+Y also redoes, as on
 * Windows. `code` is the physical key, so the shortcut works on any keyboard layout.
 */
export function historyShortcut(e: ShortcutKeys): "undo" | "redo" | null {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return null;
  const key = e.key.toLowerCase();
  if (key === "z" || e.code === "KeyZ") return e.shiftKey ? "redo" : "undo";
  if (e.ctrlKey && !e.shiftKey && (key === "y" || e.code === "KeyY")) return "redo";
  return null;
}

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
