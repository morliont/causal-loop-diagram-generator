import { describe, expect, it } from "vitest";
import { boxRect, boxSize, GRID, rectsOverlap, wrapName } from "./grid";

describe("wrapName", () => {
  it("keeps short names on one line", () => {
    expect(wrapName("Wait time")).toEqual(["Wait time"]);
  });

  it("wraps on spaces and splits words longer than a line", () => {
    expect(wrapName("Customer satisfaction score", 12)).toEqual([
      "Customer",
      "satisfaction",
      "score",
    ]);
    expect(wrapName("Supercalifragilistic", 8)).toEqual(["Supercal", "ifragili", "stic"]);
  });

  it("cuts after three lines with an ellipsis", () => {
    const lines = wrapName("one two three four five six seven", 8);
    expect(lines).toHaveLength(3);
    expect(lines[2]!.endsWith("…")).toBe(true);
  });
});

describe("boxSize", () => {
  it("is 4–10 columns wide and one row taller than its lines", () => {
    expect(boxSize("A")).toEqual({ cols: 4, rows: 2, lines: ["A"] });
    const long = boxSize("Customer satisfaction with the onboarding experience");
    expect(long.cols).toBe(10);
    expect(long.rows).toBe(long.lines.length + 1);
  });
});

describe("rects", () => {
  it("converts grid positions to pixels", () => {
    expect(boxRect({ col: 2, row: 3 }, boxSize("A"))).toEqual({
      x: 2 * GRID,
      y: 3 * GRID,
      width: 4 * GRID,
      height: 2 * GRID,
    });
  });

  it("detects overlap including a margin", () => {
    const a = { x: 0, y: 0, width: 96, height: 48 };
    const b = { x: 120, y: 0, width: 96, height: 48 };
    expect(rectsOverlap(a, b)).toBe(false);
    expect(rectsOverlap(a, b, GRID)).toBe(true);
  });
});
