import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Diagram } from "@/model/schema";
import { makeDiagram } from "@/test/fixtures";
import { findLoops } from "./loops";
import { labelLoops, numberLoops } from "./numbering";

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

const renumber = (d: Diagram) => numberLoops(d, findLoops(d));
const labels = (d: Diagram) => labelLoops(d, findLoops(d)).map((l) => `${l.key}=${l.label}`);

describe("numberLoops", () => {
  it("numbers R and B loops in separate series", () => {
    const d = renumber(population());
    expect(labels(d)).toEqual(["v1>v2=R1", "v1>v3=B1"]);
    expect(d.counters).toMatchObject({ nextR: 2, nextB: 2 });
  });

  it("is idempotent", () => {
    const once = renumber(population());
    expect(renumber(once)).toEqual(once);
  });

  it("gives a retyped loop a new number and restores the old one when flipped back", () => {
    let d = renumber(population());
    d = { ...d, links: { ...d.links, l4: { ...d.links.l4!, polarity: "+" } } };
    d = renumber(d);
    expect(labels(d)).toEqual(["v1>v2=R1", "v1>v3=R2"]);
    d = { ...d, links: { ...d.links, l4: { ...d.links.l4!, polarity: "-" } } };
    d = renumber(d);
    expect(labels(d)).toEqual(["v1>v2=R1", "v1>v3=B1"]);
    expect(d.counters).toMatchObject({ nextR: 3, nextB: 2 });
  });

  it("keeps the number and name of a loop that disappears and comes back", () => {
    let d = renumber(population());
    d = { ...d, loops: { ...d.loops, "v1>v3": { ...d.loops["v1>v3"]!, name: "Mortality" } } };
    const { l4, ...withoutL4 } = d.links;
    const broken = renumber({ ...d, links: withoutL4 });
    expect(broken.loops["v1>v3"]).toEqual({ numbers: { B: 1 }, name: "Mortality" });
    const restored = renumber({ ...broken, links: { ...broken.links, l4: l4! } });
    expect(labelLoops(restored, findLoops(restored))[1]).toMatchObject({
      label: "B1",
      name: "Mortality",
    });
  });

  it("prunes the oldest orphaned entries beyond the cap, never current loops", () => {
    const d = population();
    d.loops = {
      "v8>v9": { numbers: { R: 7 } },
      "v7>v9": { numbers: { R: 8 } },
      "v6>v9": { numbers: { R: 9 } },
    };
    const result = numberLoops(d, findLoops(d), 4);
    // 5 entries, cap 4: only the oldest orphan ("v8>v9") is removed.
    expect(Object.keys(result.loops)).toEqual(["v7>v9", "v6>v9", "v1>v2", "v1>v3"]);
  });
});

describe("numberLoops properties", () => {
  it("never reuses a number within a type across any sequence of sign flips", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 6 }), { maxLength: 30 }), (flips) => {
        let d = renumber(
          makeDiagram(
            ["A", "B", "C"],
            [
              ["A", "B", "+"],
              ["B", "A", "+"],
              ["B", "C", "+"],
              ["C", "B", "-"],
              ["A", "C", "+"],
              ["C", "A", "+"],
            ],
          ),
        );
        for (const n of flips) {
          const id = `l${n}`;
          const link = d.links[id]!;
          d = renumber({
            ...d,
            links: { ...d.links, [id]: { ...link, polarity: link.polarity === "+" ? "-" : "+" } },
          });
        }
        for (const type of ["R", "B"] as const) {
          const used = Object.values(d.loops)
            .map((e) => e.numbers[type])
            .filter((n): n is number => n !== undefined);
          expect(new Set(used).size).toBe(used.length);
        }
      }),
    );
  });
});
