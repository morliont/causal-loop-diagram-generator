import { describe, expect, it } from "vitest";
import { historyShortcut, type ShortcutKeys } from "./shortcuts";

const press = (keys: Partial<ShortcutKeys>): ShortcutKeys => ({
  key: "",
  code: "",
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...keys,
});

describe("historyShortcut", () => {
  it("Cmd+Z or Ctrl+Z undoes, with Shift it redoes", () => {
    expect(historyShortcut(press({ key: "z", code: "KeyZ", metaKey: true }))).toBe("undo");
    expect(historyShortcut(press({ key: "z", code: "KeyZ", ctrlKey: true }))).toBe("undo");
    expect(historyShortcut(press({ key: "Z", code: "KeyZ", metaKey: true, shiftKey: true }))).toBe(
      "redo",
    );
  });

  it("Ctrl+Y redoes, as on Windows", () => {
    expect(historyShortcut(press({ key: "y", code: "KeyY", ctrlKey: true }))).toBe("redo");
  });

  it("works by physical key on non-Latin layouts", () => {
    expect(historyShortcut(press({ key: "я", code: "KeyZ", ctrlKey: true }))).toBe("undo");
  });

  it("follows the printed letter on Latin layouts", () => {
    // AZERTY: the key printed W sits where QWERTY has Z. Cmd+W must stay "close tab".
    expect(historyShortcut(press({ key: "w", code: "KeyZ", metaKey: true }))).toBeNull();
    expect(historyShortcut(press({ key: "z", code: "KeyW", metaKey: true }))).toBe("undo");
    // QWERTZ: Z and Y are swapped.
    expect(historyShortcut(press({ key: "y", code: "KeyZ", ctrlKey: true }))).toBe("redo");
    expect(historyShortcut(press({ key: "z", code: "KeyY", ctrlKey: true }))).toBe("undo");
  });

  it("ignores plain keys, AltGr combinations and other shortcuts", () => {
    expect(historyShortcut(press({ key: "z", code: "KeyZ" }))).toBeNull();
    expect(
      historyShortcut(press({ key: "z", code: "KeyZ", ctrlKey: true, altKey: true })),
    ).toBeNull();
    expect(historyShortcut(press({ key: "c", code: "KeyC", metaKey: true }))).toBeNull();
    expect(historyShortcut(press({ key: "y", code: "KeyY", metaKey: true }))).toBeNull();
  });
});
