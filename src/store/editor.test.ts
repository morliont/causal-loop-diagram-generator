import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Command } from "@/commands/schema";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { editorReducer, type EditorAction } from "./editor";
import { startHistory } from "./history";

const NOW = "2026-10-07T09:00:00.000Z";
const apply = (...commands: Command[]): EditorAction => ({ type: "apply", commands, now: NOW });

describe("editorReducer", () => {
  it("applies a command as one undoable step", () => {
    const start = startHistory(buildSampleDiagram());
    const moved = editorReducer(
      start,
      apply({ op: "moveVariable", variable: "v1", position: { col: 70, row: 70 } }),
    );
    expect(moved.present.variables.v1!.position).toEqual({ col: 70, row: 70 });
    expect(moved.present.updatedAt).toBe(NOW);
    const undone = editorReducer(moved, { type: "undo" });
    expect(undone.present).toBe(start.present);
    expect(editorReducer(undone, { type: "redo" }).present).toBe(moved.present);
  });

  it("a command that changes nothing or is rejected adds no step", () => {
    const start = startHistory(buildSampleDiagram());
    const { col, row } = start.present.variables.v1!.position;
    expect(
      editorReducer(start, apply({ op: "moveVariable", variable: "v1", position: { col, row } })),
    ).toBe(start);
    expect(
      editorReducer(start, apply({ op: "moveVariable", variable: "v99", position: { col, row } })),
    ).toBe(start);
  });

  it("undoing every step restores the original diagram, redoing restores the last", () => {
    const command = fc.oneof(
      fc.record({
        op: fc.constant("moveVariable" as const),
        variable: fc.integer({ min: 1, max: 9 }).map((n) => `v${n}`),
        position: fc.record({
          col: fc.integer({ min: -50, max: 50 }),
          row: fc.integer({ min: -50, max: 50 }),
        }),
      }),
      fc.record({
        op: fc.constant("updateLink" as const),
        link: fc.integer({ min: 1, max: 11 }).map((n) => `l${n}`),
        polarity: fc.constantFrom("+" as const, "-" as const),
      }),
      fc.record({
        op: fc.constant("updateVariable" as const),
        variable: fc.integer({ min: 1, max: 9 }).map((n) => `v${n}`),
        name: fc.constantFrom("Morale", "Backlog", "Overtime"),
      }),
    );
    fc.assert(
      fc.property(fc.array(command, { maxLength: 20 }), (commands) => {
        const original = startHistory(buildSampleDiagram());
        const end = commands.reduce((h, c) => editorReducer(h, apply(c)), original);
        let h = end;
        for (let i = 0; i < end.past.length; i++) h = editorReducer(h, { type: "undo" });
        expect(h.present).toBe(original.present);
        for (let i = 0; i < end.past.length; i++) h = editorReducer(h, { type: "redo" });
        expect(h.present).toBe(end.present);
      }),
    );
  });
});
