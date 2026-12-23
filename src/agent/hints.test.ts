import { describe, expect, it } from "vitest";
import { findLoops } from "@/analysis/loops";
import { labelLoops, numberLoops } from "@/analysis/numbering";
import { RUNAWAY_HINT, SETTLE_HINT } from "@/analysis/behavior";
import { applyBatch } from "@/commands/apply";
import type { Diagram } from "@/model/schema";
import { makeDiagram, T1 } from "@/test/fixtures";
import { diagramHints, LOOP_LIMIT } from "./hints";

const hintsFor = (d: Diagram) => {
  const numbered = numberLoops(d, findLoops(d));
  return diagramHints(numbered, labelLoops(numbered, findLoops(numbered)));
};

const nameLoops = (d: Diagram, labels: string[]) =>
  applyBatch(
    numberLoops(d, findLoops(d)),
    labels.map((label) => ({ op: "updateLoop", loop: label, name: `Story ${label}` })),
    { source: "ai", now: T1 },
  ).diagram;

describe("diagramHints", () => {
  it("gives only the behavior line for a small, named, fully linked diagram", () => {
    const d = makeDiagram(
      ["A", "B", "C"],
      [
        ["A", "B", "+"],
        ["B", "A", "+"],
        ["B", "C", "+"],
        ["C", "B", "-"],
      ],
    );
    const hints = hintsFor(nameLoops(d, ["R1", "B1"]));
    // Nothing to tidy: no size, naming or loose-variable hint, so #70's line is all there is.
    expect(hints).toHaveLength(1);
    expect(hints[0]).toContain("This shape usually climbs fast");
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
    expect(hintsFor(d)).toContain(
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
      SETTLE_HINT,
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

describe("diagramHints behavior mode (#68)", () => {
  it("flags an all-reinforcing diagram as running away, before any tidying hint", () => {
    // Two separate reinforcing loops, both unnamed: the behavior hint comes first.
    const d = makeDiagram(
      ["A", "B", "C", "D"],
      [
        ["A", "B", "+"],
        ["B", "A", "+"],
        ["C", "D", "+"],
        ["D", "C", "+"],
      ],
    );
    const hints = hintsFor(d);
    expect(hints[0]).toBe(RUNAWAY_HINT);
    expect(hints).toContain(
      "Loops without a name: R1, R2. Name each with updateLoop and a one-sentence story.",
    );
  });

  it("flags an all-balancing diagram as always settling", () => {
    const d = makeDiagram(
      ["A", "B", "C"],
      [
        ["A", "B", "+"],
        ["B", "A", "-"],
        ["B", "C", "+"],
        ["C", "B", "-"],
      ],
    );
    expect(hintsFor(nameLoops(d, ["B1", "B2"]))).toEqual([SETTLE_HINT]);
  });

  it("coaches mixed loops in plain words instead of staying silent", () => {
    const d = makeDiagram(
      ["A", "B", "C"],
      [
        ["A", "B", "+"],
        ["B", "A", "+"],
        ["B", "C", "+"],
        ["C", "B", "-"],
      ],
    );
    const hints = hintsFor(nameLoops(d, ["R1", "B1"]));
    expect(hints).toHaveLength(1);
    expect(hints[0]).toContain("A → B");
    expect(hints[0]).toContain("B → C");
    expect(hints[0]).not.toBe(SETTLE_HINT);
    expect(hints[0]).not.toBe(RUNAWAY_HINT);
  });

  it("says nothing when the loop search stopped at a cap", () => {
    const d = makeDiagram(
      ["A", "B"],
      [
        ["A", "B", "+"],
        ["B", "A", "+"],
      ],
    );
    const numbered = numberLoops(d, findLoops(d));
    const loops = labelLoops(numbered, findLoops(numbered));
    expect(loops).toHaveLength(1);
    expect(diagramHints(numbered, loops, false)).not.toContain(RUNAWAY_HINT);
    expect(diagramHints(numbered, loops, true)).toContain(RUNAWAY_HINT);
  });

  it("tells the model which variables the person locked (#72)", () => {
    const d = makeDiagram(
      ["Wait time", "Open tickets"],
      [
        ["Wait time", "Open tickets", "+"],
        ["Open tickets", "Wait time", "-"],
      ],
    );
    const withLock = applyBatch(d, [{ op: "lockVariable", variable: "v1" }], {
      source: "user",
      now: T1,
    }).diagram;
    const hint = hintsFor(withLock).find((h) => h.includes("Locked by the person"));
    expect(hint).toBeDefined();
    expect(hint).toContain("v1 Wait time");
    expect(hint).not.toContain("v2 Open tickets");
    expect(hintsFor(d).some((h) => h.includes("Locked by the person"))).toBe(false);
  });
});
