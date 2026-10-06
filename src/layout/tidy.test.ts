import { describe, expect, it } from "vitest";
import { findLoops } from "@/analysis/loops";
import type { Diagram } from "@/model/schema";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { makeDiagram } from "@/test/fixtures";
import { boxRect, boxSize, rectCenter, rectsOverlap } from "./grid";
import { OVERLAP_MARGIN, tidyDiagram, tidyPositions } from "./tidy";

function overlaps(d: Diagram): string[] {
  const vars = Object.values(d.variables);
  const found: string[] = [];
  vars.forEach((v, i) =>
    vars.slice(i + 1).forEach((w) => {
      const a = boxRect(v.position, boxSize(v.name));
      const b = boxRect(w.position, boxSize(w.name));
      if (rectsOverlap(a, b, OVERLAP_MARGIN)) found.push(`${v.id}/${w.id}`);
    }),
  );
  return found;
}

/** A loop reads as a loop when its box centres, in loop order, form a simple polygon. */
function loopIsSimple(d: Diagram, variables: string[]): boolean {
  const p = variables.map((id) => {
    const v = d.variables[id]!;
    return rectCenter(boxRect(v.position, boxSize(v.name)));
  });
  const cross = (a: (typeof p)[0], b: (typeof p)[0], c: (typeof p)[0], e: (typeof p)[0]) => {
    const d1 = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const d2 = (b.x - a.x) * (e.y - a.y) - (b.y - a.y) * (e.x - a.x);
    const d3 = (e.x - c.x) * (a.y - c.y) - (e.y - c.y) * (a.x - c.x);
    const d4 = (e.x - c.x) * (b.y - c.y) - (e.y - c.y) * (b.x - c.x);
    return d1 * d2 < 0 && d3 * d4 < 0;
  };
  for (let i = 0; i < p.length; i++)
    for (let j = i + 2; j < p.length; j++) {
      if (i === 0 && j === p.length - 1) continue;
      if (cross(p[i]!, p[(i + 1) % p.length]!, p[j]!, p[(j + 1) % p.length]!)) return false;
    }
  return true;
}

const population = () =>
  makeDiagram(
    ["Population", "Births", "Deaths"],
    [
      ["Population", "Births", "+"],
      ["Births", "Population", "+"],
      ["Population", "Deaths", "+"],
      ["Deaths", "Population", "-"],
    ],
  );

const dense = () =>
  makeDiagram(
    [
      "Pressure",
      "Features",
      "Testing",
      "Quality",
      "Bugs",
      "Debt",
      "Velocity",
      "Satisfaction",
      "Support",
      "Sales",
    ],
    [
      ["Pressure", "Features", "+"],
      ["Pressure", "Testing", "-"],
      ["Testing", "Quality", "+"],
      ["Quality", "Bugs", "-"],
      ["Quality", "Debt", "-"],
      ["Features", "Debt", "+"],
      ["Debt", "Velocity", "-"],
      ["Debt", "Bugs", "+"],
      ["Velocity", "Features", "+"],
      ["Velocity", "Pressure", "-"],
      ["Features", "Satisfaction", "+"],
      ["Bugs", "Satisfaction", "-"],
      ["Bugs", "Support", "+"],
      ["Support", "Velocity", "-"],
      ["Satisfaction", "Sales", "+"],
      ["Satisfaction", "Pressure", "-"],
      ["Sales", "Support", "+"],
    ],
  );

describe("tidyPositions", () => {
  it("is deterministic", () => {
    const d = dense();
    expect(tidyPositions(d, findLoops(d))).toEqual(tidyPositions(d, findLoops(d)));
  });

  it("positions every variable, with no overlaps, starting near the origin", () => {
    for (const d of [population(), dense(), makeDiagram(["Lonely", "Island"], [])]) {
      const tidied = tidyDiagram(d, findLoops(d));
      expect(overlaps(tidied)).toEqual([]);
      const cols = Object.values(tidied.variables).map((v) => v.position.col);
      const rows = Object.values(tidied.variables).map((v) => v.position.row);
      expect(Math.min(...cols)).toBe(2);
      expect(Math.min(...rows)).toBe(2);
    }
  });

  it("draws every loop of the sample diagram as a simple polygon", () => {
    const d = buildSampleDiagram();
    for (const loop of findLoops(d).loops) expect(loopIsSimple(d, loop.variables)).toBe(true);
  });

  it("returns nothing for an empty diagram", () => {
    const d = makeDiagram([], []);
    expect(tidyPositions(d, findLoops(d))).toEqual({});
  });
});

describe("tidyDiagram", () => {
  it("resets every link bend to the default", () => {
    const d = population();
    d.links.l1!.bend = 0.6;
    expect(tidyDiagram(d, findLoops(d)).links.l1!.bend).toBeUndefined();
  });
});
