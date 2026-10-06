import { describe, expect, it } from "vitest";
import { arcGeometry, DEFAULT_BEND } from "./arc";
import type { Point, Rect } from "./grid";

const a: Rect = { x: 0, y: 0, width: 96, height: 48 };
const b: Rect = { x: 400, y: 0, width: 96, height: 48 };

const inside = (p: Point, r: Rect) =>
  p.x > r.x && p.x < r.x + r.width && p.y > r.y && p.y < r.y + r.height;

describe("arcGeometry", () => {
  it("starts and ends outside both boxes", () => {
    const g = arcGeometry(a, b)!;
    expect(inside(g.start, a)).toBe(false);
    expect(inside(g.end, b)).toBe(false);
    expect(g.path.startsWith("M ")).toBe(true);
    expect(g.path).toContain(" A ");
  });

  it("bulges to the left of travel, so opposite links take separate curves", () => {
    const forward = arcGeometry(a, b)!;
    const back = arcGeometry(b, a)!;
    // Travelling right (screen coordinates, y down) the left side is up: smaller y.
    expect(forward.mid.y).toBeLessThan(24);
    expect(back.mid.y).toBeGreaterThan(24);
    expect(Math.abs(forward.mid.y - back.mid.y)).toBeGreaterThan(100);
  });

  it("bulges by about bend × chord", () => {
    const g = arcGeometry(a, b, DEFAULT_BEND)!;
    const chord = 400;
    expect(24 - g.mid.y).toBeCloseTo(DEFAULT_BEND * chord, -1);
  });

  it("draws a straight line for zero bend", () => {
    const g = arcGeometry(a, b, 0)!;
    expect(g.path).toContain(" L ");
    expect(g.mid.y).toBeCloseTo(24, 5);
  });

  it("puts the sign on the outside of the curve, near the arrowhead", () => {
    const g = arcGeometry(a, b)!;
    expect(g.signAt.x).toBeGreaterThan(250);
    expect(g.signAt.y).toBeLessThan(g.end.y);
  });

  it("returns null when the boxes overlap completely", () => {
    expect(arcGeometry(a, { ...a, x: 10 })).toBeNull();
  });
});
