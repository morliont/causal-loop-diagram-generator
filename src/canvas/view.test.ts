import { describe, expect, it } from "vitest";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { buildView } from "./view";

describe("buildView on the sample diagram", () => {
  const view = buildView(buildSampleDiagram());

  it("has every variable and link, each link with visible geometry", () => {
    expect(view.variables).toHaveLength(9);
    expect(view.links).toHaveLength(11);
    for (const link of view.links) expect(link.geometry).not.toBeNull();
  });

  it("lists the three named loops with labels, and a marker for each", () => {
    expect(view.loops.map((l) => `${l.label} ${l.name}`)).toEqual([
      "B1 Customers walk away",
      "R1 Burnout spiral",
      "B2 Hiring relief",
    ]);
    expect(view.markers).toHaveLength(3);
    expect(view.complete).toBe(true);
  });

  it("knows which loops each link belongs to", () => {
    const waitToStress = view.links.find((l) => l.from === "v3" && l.to === "v6")!;
    const capacityToWait = view.links.find((l) => l.from === "v8" && l.to === "v3")!;
    expect(waitToStress.loopKeys).toHaveLength(1);
    expect(capacityToWait.loopKeys).toHaveLength(2);
  });
});
