import { describe, expect, it } from "vitest";
import { applyBatch } from "@/commands/apply";
import { GRID, boxSize } from "@/layout/grid";
import { CAPS } from "@/model/caps";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { newVariable } from "./create";

const d = buildSampleDiagram();

describe("newVariable", () => {
  it("adds the variable centred on the clicked point, snapped to the grid, as one batch", () => {
    const created = newVariable(d, "  Team   morale ", { x: 500, y: 300 });
    if (!("commands" in created)) throw new Error("expected commands");
    const size = boxSize("Team morale");
    expect(created.commands).toEqual([
      { op: "addVariable", tempId: "t1", name: "Team morale" },
      {
        op: "moveVariable",
        variable: "t1",
        position: {
          col: Math.round((500 - (size.cols * GRID) / 2) / GRID),
          row: Math.round((300 - (size.rows * GRID) / 2) / GRID),
        },
      },
    ]);
    expect(created.id).toBe(`v${d.counters.nextVariable}`);
    const result = applyBatch(d, created.commands, { source: "user", now: d.updatedAt });
    expect(result.rejected).toEqual([]);
    expect(result.diagram.variables[created.id]?.name).toBe("Team morale");
  });

  it("cancels on an empty name and explains duplicates and long names", () => {
    expect(newVariable(d, "   ", { x: 0, y: 0 })).toEqual({ cancel: true });
    expect(newVariable(d, "wait time", { x: 0, y: 0 })).toEqual({
      error: "“Wait time” already exists. Variable names must be unique.",
    });
    expect(newVariable(d, "x".repeat(CAPS.nameLength + 1), { x: 0, y: 0 })).toEqual({
      error: `Names can be at most ${CAPS.nameLength} characters.`,
    });
  });

  it("refuses when the diagram is full", () => {
    let full = d;
    const extra = CAPS.variables - Object.keys(d.variables).length;
    full = applyBatch(
      full,
      Array.from({ length: extra }, (_, i) => ({ op: "addVariable", name: `Extra ${i}` })),
      { source: "user", now: d.updatedAt },
    ).diagram;
    expect(newVariable(full, "One more", { x: 0, y: 0 })).toEqual({
      error: `A diagram can have at most ${CAPS.variables} variables.`,
    });
  });
});
