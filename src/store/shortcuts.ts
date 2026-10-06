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
