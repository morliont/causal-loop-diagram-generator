import { describe, expect, it } from "vitest";
import { applyBatch } from "@/commands/apply";
import { findLoops } from "@/analysis/loops";
import { labelLoops, numberLoops } from "@/analysis/numbering";
import { makeDiagram, T1 } from "@/test/fixtures";
import { CAPS } from "./caps";
import { parseDiagram } from "./migrations";
import { diagramSchema } from "./schema";

const huge = "9".repeat(400);

describe("id and counter limits", () => {
  it("rejects absurdly long ids and loop keys without throwing", () => {
    const base = makeDiagram(["A", "B"], [["A", "B", "+"]]);
    const withVariable = {
      ...base,
      variables: { ...base.variables, [`v${huge}`]: { ...base.variables.v1!, id: `v${huge}` } },
    };
    const withLink = {
      ...base,
      links: { ...base.links, [`l${huge}`]: { ...base.links.l1!, id: `l${huge}` } },
    };
    const withLoop = { ...base, loops: { [`v1>v${huge}`]: { numbers: { R: 1 } } } };
    for (const raw of [withVariable, withLink, withLoop]) {
      const result = parseDiagram(JSON.parse(JSON.stringify(raw)));
      expect(result.ok).toBe(false);
    }
  });

  it("rejects counters above the counter cap", () => {
    const d = makeDiagram(["A"], []);
    d.counters.nextVariable = CAPS.maxCounter + 1;
    expect(parseDiagram(d).ok).toBe(false);
  });

  it("refuses new ids once a counter reaches the cap, keeping the diagram valid", () => {
    const d = makeDiagram(["A", "B"], []);
    d.counters.nextVariable = CAPS.maxCounter;
    d.counters.nextLink = CAPS.maxCounter;
    expect(parseDiagram(d).ok).toBe(true);
    const result = applyBatch(
      d,
      [
        { op: "addVariable", tempId: "t1", name: "C" },
        { op: "addLink", from: "v1", to: "v2", polarity: "+" },
      ],
      { source: "ai", now: T1 },
    );
    expect(result.rejected.map((r) => r.reason)).toEqual([
      "variable id limit reached",
      "link id limit reached",
    ]);
    expect(diagramSchema.safeParse(result.diagram).success).toBe(true);
  });

  it("leaves a loop unnumbered instead of exceeding the loop-number cap", () => {
    const d = makeDiagram(
      ["A", "B"],
      [
        ["A", "B", "+"],
        ["B", "A", "+"],
      ],
    );
    d.counters.nextR = CAPS.maxCounter;
    const numbered = numberLoops(d, findLoops(d));
    expect(numbered.counters.nextR).toBe(CAPS.maxCounter);
    expect(labelLoops(numbered, findLoops(numbered))[0]?.label).toBe("");
    expect(diagramSchema.safeParse(numbered).success).toBe(true);
  });
});
