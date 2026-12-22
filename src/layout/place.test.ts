import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Diagram, Polarity } from "@/model/schema";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { makeDiagram } from "@/test/fixtures";
import { boxRect, boxSize, GRID, rectCenter, rectsOverlap } from "./grid";
import { crosses, placeNew } from "./place";
import { OVERLAP_MARGIN } from "./tidy";

const rectOf = (d: Diagram, id: string) => {
  const v = d.variables[id]!;
  return boxRect(v.position, boxSize(v.name));
};
const centre = (d: Diagram, id: string) => rectCenter(rectOf(d, id));
const distance = (d: Diagram, a: string, b: string) => {
  const p = centre(d, a);
  const q = centre(d, b);
  return Math.hypot(p.x - q.x, p.y - q.y);
};

/** Pairs of boxes that break the overlap rule, with at least one box in `ids`. */
function overlapsWith(d: Diagram, ids: string[]): string[] {
  const found: string[] = [];
  for (const id of ids)
    for (const other of Object.keys(d.variables))
      if (other !== id && rectsOverlap(rectOf(d, id), rectOf(d, other), OVERLAP_MARGIN))
        found.push(`${id}/${other}`);
  return found;
}

/** Adds variables at the placeholder position {0,0}, as applyBatch does for the AI. */
function withNew(d: Diagram, names: string[], links: [string, string, Polarity][]): Diagram {
  const next = structuredClone(d);
  const ids = names.map((name) => {
    const id = `v${next.counters.nextVariable++}`;
    next.variables[id] = { id, name, position: { col: 0, row: 0 } };
    return id;
  });
  const resolve = (ref: string) => ids[names.indexOf(ref)] ?? ref;
  for (const [from, to, polarity] of links) {
    const id = `l${next.counters.nextLink++}`;
    next.links[id] = { id, from: resolve(from), to: resolve(to), polarity, delay: false };
  }
  return next;
}

describe("placeNew", () => {
  const sample = buildSampleDiagram();

  it("puts a new variable next to the one it links to, without overlap", () => {
    const d = withNew(sample, ["Overtime hours"], [["v6", "Overtime hours", "+"]]);
    const placed = placeNew(d, ["v10"]);
    expect(overlapsWith(placed, ["v10"])).toEqual([]);
    expect(distance(placed, "v10", "v6")).toBeLessThan(10 * GRID);
  });

  it("puts a variable linked to two others between them", () => {
    const d = makeDiagram(["A", "B"], []);
    d.variables.v2!.position = { col: 30, row: 0 };
    const placed = placeNew(
      withNew(
        d,
        ["Middle"],
        [
          ["v1", "Middle", "+"],
          ["Middle", "v2", "+"],
        ],
      ),
      ["v3"],
    );
    const { x } = centre(placed, "v3");
    expect(x).toBeGreaterThan(centre(placed, "v1").x);
    expect(x).toBeLessThan(centre(placed, "v2").x);
    expect(overlapsWith(placed, ["v3"])).toEqual([]);
  });

  it("puts an unlinked variable to the right of the diagram", () => {
    const placed = placeNew(withNew(sample, ["Weather"], []), ["v10"]);
    const right = Math.max(
      ...Object.keys(sample.variables).map((id) => rectOf(sample, id).x + rectOf(sample, id).width),
    );
    expect(rectOf(placed, "v10").x).toBeGreaterThan(right);
  });

  it("never moves existing variables", () => {
    const d = withNew(
      sample,
      ["X", "Y"],
      [
        ["v3", "X", "+"],
        ["X", "Y", "-"],
      ],
    );
    const placed = placeNew(d, ["v10", "v11"]);
    for (const id of Object.keys(sample.variables))
      expect(placed.variables[id]!.position).toEqual(sample.variables[id]!.position);
  });

  it("places several new variables without overlapping each other", () => {
    const names = ["P", "Q", "R", "S", "T"];
    const d = withNew(
      sample,
      names,
      names.map((n) => ["v3", n, "+"] as [string, string, Polarity]),
    );
    const ids = ["v10", "v11", "v12", "v13", "v14"];
    expect(overlapsWith(placeNew(d, ids), ids)).toEqual([]);
  });

  it("prefers a spot whose link crosses nothing", () => {
    // Two wide boxes block the space above and below A (diagonals too); their link runs
    // through A, left of its centre. The free spots left and right of A are equally
    // close, and the tie-break (row, then column) would pick the left one, where Z's
    // link to A crosses that link.
    const wide = "W".repeat(28); // 10 columns
    const d = makeDiagram(["A", `${wide}1`.slice(0, 28), `${wide}2`.slice(0, 28)], []);
    d.links.l1 = { id: "l1", from: "v2", to: "v3", polarity: "+", delay: false };
    d.counters.nextLink = 2;
    d.variables.v1!.position = { col: 10, row: 10 };
    d.variables.v2!.position = { col: 6, row: 4 };
    d.variables.v3!.position = { col: 6, row: 16 };
    const placed = placeNew(withNew(d, ["Z"], [["v1", "Z", "+"]]), ["v4"]);
    expect(placed.variables.v4!.position).toEqual({ col: 16, row: 10 });
  });

  it("grows a chain of new variables out from the diagram, whatever their id order", () => {
    // v10 links only to v11, which links to v3: v11 must be placed first, then v10 by it.
    const d = withNew(
      sample,
      ["Burnout", "Overtime"],
      [
        ["v3", "Overtime", "+"],
        ["Overtime", "Burnout", "+"],
      ],
    );
    const placed = placeNew(d, ["v10", "v11"]);
    expect(distance(placed, "v11", "v3")).toBeLessThan(10 * GRID);
    expect(distance(placed, "v10", "v11")).toBeLessThan(10 * GRID);
    expect(overlapsWith(placed, ["v10", "v11"])).toEqual([]);
  });

  it("counts a neighbour linked both ways once", () => {
    const one = withNew(sample, ["X"], [["v3", "X", "+"]]);
    const both = withNew(
      sample,
      ["X"],
      [
        ["v3", "X", "+"],
        ["X", "v3", "-"],
      ],
    );
    expect(placeNew(both, ["v10"]).variables.v10!.position).toEqual(
      placeNew(one, ["v10"]).variables.v10!.position,
    );
  });

  it("is deterministic and ignores ids that are not variables", () => {
    const d = withNew(sample, ["X"], [["v2", "X", "+"]]);
    expect(placeNew(d, ["v10"])).toEqual(placeNew(d, ["v10"]));
    expect(placeNew(sample, ["v99"])).toBe(sample);
  });

  it("never breaks the overlap rule (property)", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            name: fc.stringMatching(/^[A-Za-z][A-Za-z ]{0,40}$/),
            to: fc.integer({ min: 1, max: 9 }),
          }),
          { minLength: 1, maxLength: 8 },
        ),
        (added) => {
          const names = added.map((a, i) => `${a.name} ${i}`);
          // Odd targets link to the previous new variable instead of an existing one.
          const links = added.map((a, i) => {
            const target = i > 0 && a.to % 2 === 1 ? names[i - 1]! : `v${a.to}`;
            return [target, names[i]!, "+"] as [string, string, Polarity];
          });
          const d = withNew(sample, names, links);
          const ids = names.map((_, i) => `v${10 + i}`);
          expect(overlapsWith(placeNew(d, ids), ids)).toEqual([]);
        },
      ),
      { numRuns: 40 },
    );
  });
});

describe("crosses", () => {
  const p = (x: number, y: number) => ({ x, y });
  it("detects a proper crossing but not a shared end", () => {
    expect(crosses(p(0, 0), p(10, 10), p(0, 10), p(10, 0))).toBe(true);
    expect(crosses(p(0, 0), p(10, 10), p(10, 10), p(20, 0))).toBe(false);
    expect(crosses(p(0, 0), p(10, 0), p(0, 5), p(10, 5))).toBe(false);
  });
});
