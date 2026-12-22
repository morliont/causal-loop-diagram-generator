import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Diagram, Polarity } from "@/model/schema";
import { makeDiagram } from "@/test/fixtures";
import { canonicalKey } from "./canonical";
import { findLoops, loopType } from "./loops";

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

/** Complete directed graph on n variables (every ordered pair linked). */
function complete(n: number): Diagram {
  const names = Array.from({ length: n }, (_, i) => `V${i + 1}`);
  const links: Array<[string, string, Polarity]> = [];
  for (const a of names) for (const b of names) if (a !== b) links.push([a, b, "+"]);
  return makeDiagram(names, links);
}

describe("canonicalKey", () => {
  it("rotates to start at the lowest numeric id", () => {
    expect(canonicalKey(["v10", "v2", "v5"])).toBe("v2>v5>v10");
    expect(canonicalKey(["v2", "v5", "v10"])).toBe("v2>v5>v10");
  });
});

describe("loopType", () => {
  it("is B for an odd number of negative links, R otherwise", () => {
    expect(loopType(["+", "+"])).toBe("R");
    expect(loopType(["+", "-"])).toBe("B");
    expect(loopType(["-", "-"])).toBe("R");
  });
});

describe("findLoops", () => {
  it("finds nothing in a diagram without cycles", () => {
    expect(findLoops(makeDiagram(["A", "B"], [["A", "B", "+"]]))).toEqual({
      loops: [],
      complete: true,
    });
  });

  it("finds the population loops with keys, links and types", () => {
    expect(findLoops(population())).toEqual({
      loops: [
        { key: "v1>v2", variables: ["v1", "v2"], links: ["l1", "l2"], type: "R" },
        { key: "v1>v3", variables: ["v1", "v3"], links: ["l3", "l4"], type: "B" },
      ],
      complete: true,
    });
  });

  it("finds every elementary cycle of complete graphs", () => {
    expect(findLoops(complete(3)).loops).toHaveLength(5);
    expect(findLoops(complete(4)).loops).toHaveLength(20);
  });

  it("stops at the loop cap and reports an incomplete analysis", () => {
    const result = findLoops(complete(6)); // 409 loops exist
    expect(result.loops).toHaveLength(200);
    expect(result.complete).toBe(false);
  });

  it("is complete when there are exactly as many loops as the cap", () => {
    const result = findLoops(complete(4), { maxLoops: 20, maxSteps: 100_000 }); // 20 loops
    expect(result.loops).toHaveLength(20);
    expect(result.complete).toBe(true);
    expect(findLoops(complete(4), { maxLoops: 19, maxSteps: 100_000 }).complete).toBe(false);
  });

  it("stops at the step cap", () => {
    const result = findLoops(complete(4), { maxLoops: 200, maxSteps: 5 });
    expect(result.complete).toBe(false);
  });

  it("does not depend on the insertion order of records", () => {
    const d = population();
    const reversed: Diagram = {
      ...d,
      variables: Object.fromEntries(Object.entries(d.variables).reverse()),
      links: Object.fromEntries(Object.entries(d.links).reverse()),
    };
    expect(findLoops(reversed)).toEqual(findLoops(d));
  });
});

// ---------- property tests ----------

const graphArb = fc.integer({ min: 2, max: 7 }).chain((n) =>
  fc
    .uniqueArray(
      fc.record({
        from: fc.integer({ min: 1, max: n }),
        to: fc.integer({ min: 1, max: n }),
        polarity: fc.constantFrom<Polarity>("+", "-"),
      }),
      { selector: (l) => `${l.from}>${l.to}`, maxLength: 18 },
    )
    .map((links) => {
      const names = Array.from({ length: n }, (_, i) => `Var ${i + 1}`);
      return makeDiagram(
        names,
        links
          .filter((l) => l.from !== l.to)
          .map((l) => [`Var ${l.from}`, `Var ${l.to}`, l.polarity] as [string, string, Polarity]),
      );
    }),
);

describe("findLoops properties", () => {
  it("returns valid, unique, canonical loops with the right type", () => {
    fc.assert(
      fc.property(graphArb, (d) => {
        const { loops } = findLoops(d);
        const keys = new Set<string>();
        for (const loop of loops) {
          expect(keys.has(loop.key)).toBe(false);
          keys.add(loop.key);
          expect(loop.key).toBe(canonicalKey(loop.variables));
          expect(loop.links).toHaveLength(loop.variables.length);
          const polarities: Polarity[] = [];
          loop.variables.forEach((from, i) => {
            const to = loop.variables[(i + 1) % loop.variables.length]!;
            const link = d.links[loop.links[i]!]!;
            expect(link.from).toBe(from);
            expect(link.to).toBe(to);
            polarities.push(link.polarity);
          });
          const negatives = polarities.filter((p) => p === "-").length;
          expect(loop.type).toBe(negatives % 2 === 1 ? "B" : "R");
        }
      }),
    );
  });

  it("gives the same canonical key for every rotation", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.integer({ min: 1, max: 99 }), { minLength: 2, maxLength: 8 }),
        fc.nat(),
        (numbers, shift) => {
          const ids = numbers.map((n) => `v${n}`);
          const k = shift % ids.length;
          const rotated = [...ids.slice(k), ...ids.slice(0, k)];
          expect(canonicalKey(rotated)).toBe(canonicalKey(ids));
        },
      ),
    );
  });
});
