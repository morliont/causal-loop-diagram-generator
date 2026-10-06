import { describe, expect, it } from "vitest";
import { createEmptyDiagram } from "@/model/diagram";
import type { Diagram } from "@/model/schema";
import { FIXED_ID, T0 } from "@/test/fixtures";
import { MAX_UNDO, canRedo, canUndo, commit, redo, startHistory, undo } from "./history";

/** Distinct diagram snapshots, told apart by title. */
const snapshot = (n: number): Diagram =>
  createEmptyDiagram({ id: FIXED_ID, now: T0, title: `Step ${n}` });

describe("history", () => {
  it("starts with nothing to undo or redo", () => {
    const h = startHistory(snapshot(0));
    expect(h.present.title).toBe("Step 0");
    expect(canUndo(h)).toBe(false);
    expect(canRedo(h)).toBe(false);
    expect(undo(h)).toBe(h);
    expect(redo(h)).toBe(h);
  });

  it("undoes and redoes commits in order", () => {
    const s0 = snapshot(0);
    const s1 = snapshot(1);
    const s2 = snapshot(2);
    let h = commit(commit(startHistory(s0), s1), s2);
    h = undo(h);
    expect(h.present).toBe(s1);
    h = undo(h);
    expect(h.present).toBe(s0);
    expect(canUndo(h)).toBe(false);
    h = redo(redo(h));
    expect(h.present).toBe(s2);
    expect(canRedo(h)).toBe(false);
  });

  it("a new commit after undo drops the redo steps", () => {
    let h = commit(commit(startHistory(snapshot(0)), snapshot(1)), snapshot(2));
    h = undo(undo(h));
    h = commit(h, snapshot(3));
    expect(canRedo(h)).toBe(false);
    expect(undo(h).present.title).toBe("Step 0");
  });

  it("committing the current snapshot again is not a step", () => {
    const h = startHistory(snapshot(0));
    expect(commit(h, h.present)).toBe(h);
  });

  it(`keeps at most ${MAX_UNDO} undo steps, dropping the oldest`, () => {
    let h = startHistory(snapshot(0));
    for (let i = 1; i <= MAX_UNDO + 5; i++) h = commit(h, snapshot(i));
    expect(h.past).toHaveLength(MAX_UNDO);
    while (canUndo(h)) h = undo(h);
    expect(h.present.title).toBe("Step 5");
  });
});
