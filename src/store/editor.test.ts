import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Command } from "@/commands/schema";
import { analyseView, structureKey } from "@/canvas/view";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { editorReducer, startEditor, type EditorAction } from "./editor";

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
    const start = startEditor(buildSampleDiagram());
    const moved = editorReducer(
      start,
      apply({ op: "moveVariable", variable: "v1", position: { col: 70, row: 70 } }),
    );
    expect(moved.history.present.variables.v1!.position).toEqual({ col: 70, row: 70 });
    expect(moved.history.present.updatedAt).toBe(NOW);
    const undone = editorReducer(moved, { type: "undo" });
    expect(undone.history.present).toBe(start.history.present);
    expect(editorReducer(undone, { type: "redo" }).history.present).toBe(moved.history.present);
  });

  it("a command that changes nothing or is rejected adds no step", () => {
    const start = startEditor(buildSampleDiagram());
    const { col, row } = start.history.present.variables.v1!.position;
    expect(
      editorReducer(start, apply({ op: "moveVariable", variable: "v1", position: { col, row } })),
    ).toBe(start);
    const rejected = editorReducer(
      start,
      apply({ op: "moveVariable", variable: "v99", position: { col, row } }),
    );
    expect(rejected.history).toBe(start.history);
    expect(rejected.note).toMatchObject({ tone: "error" });
  });

  it("leaves a note when an edit changes the loops; undo clears it", () => {
    const start = startEditor(buildSampleDiagram());
    const link = Object.values(start.history.present.links).find(
      (l) => l.from === "v6" && l.to === "v7",
    )!;
    const broken = editorReducer(start, apply({ op: "removeLink", link: link.id }));
    expect(broken.note).toMatchObject({ text: "Loop R1 Burnout spiral is broken.", tone: "info" });
    expect(editorReducer(broken, { type: "undo" }).note).toBeNull();
    expect(editorReducer(broken, { type: "dismissNote" }).note).toBeNull();
    const moved = editorReducer(
      broken,
      apply({ op: "moveVariable", variable: "v1", position: { col: 90, row: 90 } }),
    );
    expect(moved.note).toBeNull(); // an edit without loop changes clears the old note
  });

  it("undoing every step restores the original diagram, redoing restores the last", () => {
    fc.assert(
      fc.property(fc.array(command, { maxLength: 20 }), (commands) => {
        const original = startEditor(buildSampleDiagram());
        const end = commands.reduce((h, c) => editorReducer(h, apply(c)), original);
        let h = end;
        for (let i = 0; i < end.history.past.length; i++) h = editorReducer(h, { type: "undo" });
        expect(h.history.present).toBe(original.history.present);
        for (let i = 0; i < end.history.past.length; i++) h = editorReducer(h, { type: "redo" });
        expect(h.history.present).toBe(end.history.present);
      }),
    );
  });

  it("diagrams with the same structure key have the same loops (the canvas cache is safe)", () => {
    fc.assert(
      fc.property(fc.array(command, { maxLength: 20 }), (commands) => {
        const end = commands.reduce(
          (h, c) => editorReducer(h, apply(c)),
          startEditor(buildSampleDiagram()),
        );
        const seen = new Map<string, ReturnType<typeof analyseView>>();
        for (const d of [...end.history.past, end.history.present, ...end.history.future]) {
          const key = structureKey(d);
          const analysis = analyseView(d);
          if (seen.has(key)) expect(analysis).toEqual(seen.get(key));
          else seen.set(key, analysis);
        }
      }),
    );
  });

  it("starts with an error note when opening found a problem", () => {
    expect(startEditor(buildSampleDiagram(), "Could not read it.").note).toEqual({
      id: 1,
      text: "Could not read it.",
      tone: "error",
    });
    expect(startEditor(buildSampleDiagram()).note).toBeNull();
  });
});
