import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Command } from "@/commands/schema";
import { analyseView, structureKey } from "@/canvas/view";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { editorReducer, type EditorAction } from "./editor";
import { startHistory } from "./history";

const NOW = "2026-10-07T09:00:00.000Z";
const apply = (...commands: Command[]): EditorAction => ({ type: "apply", commands, now: NOW });

/** Manual edits on the sample: moves, renames, link changes and loop names. */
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
    op: fc.constant("removeLink" as const),
    link: fc.integer({ min: 1, max: 11 }).map((n) => `l${n}`),
  }),
  fc.record({
    op: fc.constant("addLink" as const),
    from: fc.integer({ min: 1, max: 9 }).map((n) => `v${n}`),
    to: fc.integer({ min: 1, max: 9 }).map((n) => `v${n}`),
    polarity: fc.constantFrom("+" as const, "-" as const),
  }),
  fc.record({
    op: fc.constant("updateLoop" as const),
    loop: fc.constantFrom("R1", "B1", "B2", "R2", "B3"),
    name: fc.constantFrom("Spiral", "Relief"),
  }),
  fc.record({
    op: fc.constant("updateVariable" as const),
    variable: fc.integer({ min: 1, max: 9 }).map((n) => `v${n}`),
    name: fc.constantFrom("Morale", "Backlog", "Overtime"),
  }),
);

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

  it("diagrams with the same structure key have the same loops (the canvas cache is safe)", () => {
    fc.assert(
      fc.property(fc.array(command, { maxLength: 20 }), (commands) => {
        const end = commands.reduce(
          (h, c) => editorReducer(h, apply(c)),
          startHistory(buildSampleDiagram()),
        );
        const seen = new Map<string, ReturnType<typeof analyseView>>();
        for (const d of [...end.past, end.present, ...end.future]) {
          const key = structureKey(d);
          const analysis = analyseView(d);
          if (seen.has(key)) expect(analysis).toEqual(seen.get(key));
          else seen.set(key, analysis);
        }
      }),
    );
  });
});
