import { describe, expect, it } from "vitest";
import { findLoops } from "@/analysis/loops";
import { labelLoops, numberLoops } from "@/analysis/numbering";
import { applyBatch } from "@/commands/apply";
import type { Diagram } from "@/model/schema";
import { makeDiagram, T1 } from "@/test/fixtures";
import { diagramHints, LOOP_LIMIT } from "./hints";

const hintsFor = (d: Diagram) => {
  const numbered = numberLoops(d, findLoops(d));
  return diagramHints(numbered, labelLoops(numbered, findLoops(numbered)));
};

describe("diagramHints", () => {
  it("gives none for a small, named, fully linked diagram", () => {
    const d = makeDiagram(
      ["A", "B"],
      [
        ["A", "B", "+"],
        ["B", "A", "+"],
      ],
    );
    const named = applyBatch(
      numberLoops(d, findLoops(d)),
      [{ op: "updateLoop", loop: "R1", name: "Growth" }],
      { source: "ai", now: T1 },
    );
    expect(hintsFor(named.diagram)).toEqual([]);
  });

  it("asks to simplify or split past the loop limit", () => {
    // Every pair linked both ways: far more than LOOP_LIMIT loops.
    const names = ["A", "B", "C", "D"];
    const links = names.flatMap((a) =>
      names.filter((b) => b !== a).map((b) => [a, b, "+"] as [string, string, "+"]),
    );
    const d = makeDiagram(names, links);
    const loops = findLoops(d).loops.length;
    expect(loops).toBeGreaterThan(LOOP_LIMIT);
    expect(hintsFor(d)[0]).toBe(
      `This diagram has ${loops} loops and 4 variables, more than most people can read. Before adding more, ask the person whether to simplify it (merge variables that say the same thing, drop side loops) or split it into a second diagram.`,
    );
  });

  it("lists unnamed loops by label and loose variables by id, never by name", () => {
    const d = makeDiagram(
      ["Secret A", "Secret B", "Alone"],
      [
        ["Secret A", "Secret B", "+"],
        ["Secret B", "Secret A", "-"],
      ],
    );
    const hints = hintsFor(d);
    expect(hints).toEqual([
      "Loops without a name: B1. Name each with updateLoop and a one-sentence story.",
      "Variables without links: v3. Link them into the story or remove them.",
    ]);
    expect(hints.join(" ")).not.toMatch(/Secret|Alone/);
  });

  it("shortens long lists", () => {
    const names = Array.from({ length: 8 }, (_, i) => `N${i}`);
    expect(hintsFor(makeDiagram(names, []))).toContain(
      "Variables without links: v1, v2, v3, v4, v5 and 3 more. Link them into the story or remove them.",
    );
  });
});
