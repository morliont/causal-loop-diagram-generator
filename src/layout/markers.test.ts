import { describe, expect, it } from "vitest";
import { findLoops } from "@/analysis/loops";
import { labelLoops, numberLoops } from "@/analysis/numbering";
import { makeDiagram } from "@/test/fixtures";
import { ALWAYS_SHOW_MARKERS, loopMarkers, visibleMarkers, type LoopMarker } from "./markers";

function triangle(clockwise: boolean) {
  const d = makeDiagram(
    ["A", "B", "C"],
    [
      ["A", "B", "+"],
      ["B", "C", "+"],
      ["C", "A", "+"],
    ],
  );
  d.variables.v1!.position = { col: 0, row: 0 };
  d.variables.v2!.position = clockwise ? { col: 20, row: 0 } : { col: 0, row: 20 };
  d.variables.v3!.position = { col: 20, row: 20 };
  const numbered = numberLoops(d, findLoops(d));
  return { d: numbered, loops: labelLoops(numbered, findLoops(numbered)) };
}

describe("loopMarkers", () => {
  it("places a marker at the loop centroid with its label", () => {
    const { d, loops } = triangle(true);
    const [marker] = loopMarkers(d, loops);
    expect(marker).toMatchObject({ key: "v1>v2>v3", label: "R1", type: "R" });
    expect(marker!.at.x).toBeGreaterThan(200);
    expect(marker!.at.y).toBeGreaterThan(150);
  });

  it("knows which way the loop turns on screen", () => {
    expect(loopMarkers(triangle(true).d, triangle(true).loops)[0]!.clockwise).toBe(true);
    expect(loopMarkers(triangle(false).d, triangle(false).loops)[0]!.clockwise).toBe(false);
  });

  it("reports a two-variable loop as clockwise", () => {
    const d = makeDiagram(
      ["A", "B"],
      [
        ["A", "B", "+"],
        ["B", "A", "-"],
      ],
    );
    const numbered = numberLoops(d, findLoops(d));
    const loops = labelLoops(numbered, findLoops(numbered));
    expect(loopMarkers(numbered, loops)[0]!.clockwise).toBe(true);
  });

  it("nudges markers that would overlap", () => {
    const d = makeDiagram(
      ["A", "B"],
      [
        ["A", "B", "+"],
        ["B", "A", "-"],
      ],
    );
    const numbered = numberLoops(d, findLoops(d));
    const loops = labelLoops(numbered, findLoops(numbered));
    const twice = loopMarkers(numbered, [loops[0]!, { ...loops[0]!, key: "copy" }]);
    expect(twice[1]!.at.y).toBeGreaterThan(twice[0]!.at.y);
  });
});

describe("visibleMarkers", () => {
  const marker = (key: string, name?: string): LoopMarker => ({
    key,
    label: key,
    type: "R",
    at: { x: 0, y: 0 },
    clockwise: true,
    ...(name ? { name } : {}),
  });

  it("shows every marker for up to 8 loops", () => {
    const markers = Array.from({ length: ALWAYS_SHOW_MARKERS }, (_, i) => marker(`k${i}`));
    expect(visibleMarkers(markers, null)).toHaveLength(ALWAYS_SHOW_MARKERS);
  });

  it("shows only named and active markers above 8 loops", () => {
    const markers = Array.from({ length: 12 }, (_, i) =>
      marker(`k${i}`, i === 3 ? "Named" : undefined),
    );
    expect(visibleMarkers(markers, "k7").map((m) => m.key)).toEqual(["k3", "k7"]);
  });
});
