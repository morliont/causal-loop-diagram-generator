import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Command } from "@/commands/schema";
import { analyseView, structureKey } from "@/canvas/view";
import { boxRect, boxSize, rectsOverlap } from "@/layout/grid";
import { OVERLAP_MARGIN } from "@/layout/tidy";
import { createEmptyDiagram } from "@/model/diagram";
import type { Diagram } from "@/model/schema";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { FIXED_ID } from "@/test/fixtures";
import { appliedChangeSets, editorReducer, startEditor, type EditorAction } from "./editor";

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
    expect(moved.history.present.diagram.variables.v1!.position).toEqual({ col: 70, row: 70 });
    expect(moved.history.present.diagram.updatedAt).toBe(NOW);
    const undone = editorReducer(moved, { type: "undo" });
    expect(undone.history.present.diagram).toBe(start.history.present.diagram);
    expect(editorReducer(undone, { type: "redo" }).history.present.diagram).toBe(
      moved.history.present.diagram,
    );
  });

  it("a command that changes nothing or is rejected adds no step", () => {
    const start = startEditor(buildSampleDiagram());
    const { col, row } = start.history.present.diagram.variables.v1!.position;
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
    const link = Object.values(start.history.present.diagram.links).find(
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
        expect(h.history.present.diagram).toBe(original.history.present.diagram);
        for (let i = 0; i < end.history.past.length; i++) h = editorReducer(h, { type: "redo" });
        expect(h.history.present.diagram).toBe(end.history.present.diagram);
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
        for (const { diagram: d } of [
          ...end.history.past,
          end.history.present,
          ...end.history.future,
        ]) {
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

describe("AI steps", () => {
  const ai = (changeSetId: string, ...commands: Command[]): EditorAction => ({
    type: "apply",
    commands,
    now: NOW,
    source: "ai",
    changeSetId,
  });
  const overlapping = (d: Diagram) => {
    const boxes = Object.values(d.variables).map((v) => boxRect(v.position, boxSize(v.name)));
    return boxes.some((a, i) => boxes.slice(i + 1).some((b) => rectsOverlap(a, b, OVERLAP_MARGIN)));
  };

  it("places the AI's new variables next to their neighbours, in one step", () => {
    const start = startEditor(buildSampleDiagram());
    const next = editorReducer(
      start,
      ai(
        "c1",
        { op: "addVariable", tempId: "t1", name: "Overtime hours" },
        { op: "addLink", from: "v6", to: "t1", polarity: "+" },
      ),
    );
    const d = next.history.present.diagram;
    expect(next.history.past).toHaveLength(1);
    expect(d.variables.v10!.position).not.toEqual({ col: 0, row: 0 });
    expect(overlapping(d)).toBe(false);
    for (const id of Object.keys(start.history.present.diagram.variables))
      expect(d.variables[id]!.position).toEqual(
        start.history.present.diagram.variables[id]!.position,
      );
    expect(next.history.present).toMatchObject({ source: "ai", changeSetId: "c1" });
    expect(next.history.present.summary?.variables.added).toEqual(["v10"]);
    expect(next.note).toBeNull();
  });

  it("lays out a first draft in an empty diagram", () => {
    const empty = startEditor(createEmptyDiagram({ id: FIXED_ID, now: NOW }));
    const draft = editorReducer(
      empty,
      ai(
        "c1",
        { op: "addVariable", tempId: "t1", name: "Workload" },
        { op: "addVariable", tempId: "t2", name: "Stress" },
        { op: "addVariable", tempId: "t3", name: "Productivity" },
        { op: "addLink", from: "t1", to: "t2", polarity: "+" },
        { op: "addLink", from: "t2", to: "t3", polarity: "-" },
        { op: "addLink", from: "t3", to: "t1", polarity: "-" },
      ),
    ).history.present.diagram;
    expect(overlapping(draft)).toBe(false);
    expect(
      new Set(Object.values(draft.variables).map((v) => JSON.stringify(v.position))).size,
    ).toBe(3);
  });

  it("applies the valid part of an AI batch", () => {
    const next = editorReducer(
      startEditor(buildSampleDiagram()),
      ai(
        "c1",
        { op: "setTitle", title: "Support team" },
        { op: "removeVariable", variable: "v99" },
      ),
    );
    expect(next.history.present.diagram.title).toBe("Support team");
  });

  it("knows which AI change sets are applied after undo and redo", () => {
    let s = startEditor(buildSampleDiagram());
    s = editorReducer(s, ai("c1", { op: "setContext", text: "A support team" }));
    s = editorReducer(
      s,
      apply({ op: "moveVariable", variable: "v1", position: { col: 1, row: 1 } }),
    );
    expect(appliedChangeSets(s.history)).toEqual(new Set(["c1"]));
    s = editorReducer(editorReducer(s, { type: "undo" }), { type: "undo" });
    expect(appliedChangeSets(s.history)).toEqual(new Set());
    s = editorReducer(s, { type: "redo" });
    expect(appliedChangeSets(s.history)).toEqual(new Set(["c1"]));
  });

  it("while locked, ignores manual edits, undo and redo but applies the AI's batch", () => {
    const move = apply({ op: "moveVariable", variable: "v1", position: { col: 1, row: 1 } });
    let s = editorReducer(startEditor(buildSampleDiagram()), move);
    s = editorReducer(s, { type: "lock" });
    expect(editorReducer(s, move)).toBe(s);
    expect(editorReducer(s, { type: "undo" })).toBe(s);
    s = editorReducer(s, ai("c1", { op: "setTitle", title: "Locked edit" }));
    expect(s.history.present.diagram.title).toBe("Locked edit");
    s = editorReducer(s, { type: "unlock" });
    expect(editorReducer(s, { type: "undo" }).history.present.diagram.title).not.toBe(
      "Locked edit",
    );
  });
});
