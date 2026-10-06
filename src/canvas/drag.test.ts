import { describe, expect, it } from "vitest";
import { applyBatch } from "@/commands/apply";
import { GRID } from "@/layout/grid";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { moveCommand, snapToCell, withPosition } from "./drag";
import { analyseView, buildView, structureKey } from "./view";

describe("snapToCell", () => {
  it("rounds a pixel position to the nearest grid cell", () => {
    expect(snapToCell({ x: 0, y: 0 })).toEqual({ col: 0, row: 0 });
    expect(snapToCell({ x: GRID * 3 + 11, y: GRID * -2 - 13 })).toEqual({ col: 3, row: -3 });
  });
});

describe("withPosition", () => {
  it("returns a copy with one variable moved and leaves the original alone", () => {
    const d = buildSampleDiagram();
    const before = structuredClone(d);
    const moved = withPosition(d, "v1", { col: 40, row: 50 });
    expect(moved.variables.v1!.position).toEqual({ col: 40, row: 50 });
    expect(moved.variables.v2).toBe(d.variables.v2);
    expect(moved.links).toBe(d.links);
    expect(d).toEqual(before);
  });

  it("returns the same diagram for an unknown variable", () => {
    const d = buildSampleDiagram();
    expect(withPosition(d, "v99", { col: 1, row: 1 })).toBe(d);
  });
});

describe("moveCommand", () => {
  it("builds a moveVariable command for the snapped cell", () => {
    const d = buildSampleDiagram();
    expect(moveCommand(d, "v1", { x: GRID * 5 + 2, y: GRID * 7 - 2 })).toEqual({
      op: "moveVariable",
      variable: "v1",
      position: { col: 5, row: 7 },
    });
  });

  it("returns null when the variable lands where it started or does not exist", () => {
    const d = buildSampleDiagram();
    const { col, row } = d.variables.v1!.position;
    expect(moveCommand(d, "v1", { x: col * GRID + 3, y: row * GRID - 3 })).toBeNull();
    expect(moveCommand(d, "v99", { x: 0, y: 0 })).toBeNull();
  });

  it("produces a command that applyBatch accepts as a user edit", () => {
    const d = buildSampleDiagram();
    const cmd = moveCommand(d, "v3", { x: GRID * 60, y: GRID * 60 })!;
    const result = applyBatch(d, [cmd], { source: "user", now: d.updatedAt });
    expect(result.rejected).toEqual([]);
    expect(result.diagram.variables.v3!.position).toEqual({ col: 60, row: 60 });
  });
});

describe("drag preview geometry", () => {
  it("moves the dragged box and its arcs while the loops stay the same", () => {
    const d = buildSampleDiagram();
    const analysis = analyseView(d);
    const before = buildView(d, analysis);
    const after = buildView(withPosition(d, "v3", { col: 80, row: 80 }), analysis);

    expect(after.variables.find((v) => v.id === "v3")!.rect).toMatchObject({
      x: 80 * GRID,
      y: 80 * GRID,
    });
    const arcs = (view: typeof before) =>
      view.links.filter((l) => l.from === "v3" || l.to === "v3").map((l) => l.geometry?.path);
    expect(arcs(after)).not.toEqual(arcs(before));
    expect(after.loops).toBe(before.loops);
    expect(after.markers.map((m) => m.at)).not.toEqual(before.markers.map((m) => m.at));
  });
});

describe("analyseView", () => {
  it("finds the same loops wherever the variables are", () => {
    const d = buildSampleDiagram();
    const moved = withPosition(withPosition(d, "v1", { col: -30, row: 90 }), "v6", {
      col: 0,
      row: 0,
    });
    expect(analyseView(moved)).toEqual(analyseView(d));
  });
});

describe("structureKey", () => {
  it("ignores positions, titles and timestamps but not links or loop names", () => {
    const d = buildSampleDiagram();
    const key = structureKey(d);
    expect(structureKey(withPosition(d, "v1", { col: 99, row: 99 }))).toBe(key);
    expect(structureKey({ ...d, title: "Other", updatedAt: "2030-01-01T00:00:00.000Z" })).toBe(key);
    const now = d.updatedAt;
    const changed = (commands: unknown[]) =>
      structureKey(applyBatch(d, commands, { source: "user", now }).diagram);
    expect(changed([{ op: "updateLink", link: "l1", polarity: "-" }])).not.toBe(key);
    expect(changed([{ op: "removeLink", link: "l1" }])).not.toBe(key);
    expect(changed([{ op: "updateLoop", loop: "R1", name: "Spiral" }])).not.toBe(key);
  });
});
