import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { makeDiagram } from "@/test/fixtures";
import type { Diagram } from "@/model/schema";
import { RUNAWAY_HINT, SETTLE_HINT } from "./behavior";
import { findLoops, type LoopType } from "./loops";
import { labelLoops } from "./numbering";
import {
  PATTERNS,
  coachingFor,
  loopShapes,
  patternFor,
  renderSentence,
  type LoopShape,
  type Signature,
} from "./patterns";

/** Words that only belong in the answer to "what is this shape called?". */
const JARGON = [
  "overshoot",
  "collapse",
  "limits to growth",
  "goal-seeking",
  "goal seeking",
  "oscillation",
  "archetype",
  "s-curve",
  "s shaped",
  "exponential",
  "reinforcing loop",
  "balancing loop",
];

/** The sentence is said in plain words: no jargon, and never the standard name. */
const expectPlainWording = (sentence: string) => {
  for (const word of JARGON) expect(sentence.toLowerCase()).not.toContain(word);
  for (const pattern of PATTERNS) expect(sentence).not.toContain(pattern.name);
};

const coaching = (d: Diagram) => {
  const analysis = findLoops(d);
  return coachingFor(d, labelLoops(d, analysis), analysis.complete);
};

describe("coachingFor", () => {
  it("reads growth that runs into a late pushback as overshoot, about the diagram's own variables", () => {
    // Clearing tickets grows the workload, and the burnout that would push back only
    // arrives weeks later: one reinforcing loop, one delayed balancing loop.
    const d = makeDiagram(
      ["Hours worked", "Burnout", "Tickets closed"],
      [
        ["Hours worked", "Burnout", "+"],
        ["Burnout", "Hours worked", "-", true],
        ["Tickets closed", "Hours worked", "+"],
        ["Hours worked", "Tickets closed", "+"],
      ],
    );
    const result = coaching(d)!;
    expect(result.pattern.id).toBe("overshoot");
    expect(result.sentence).toBe(
      "This shape usually climbs past the level it is aiming for and then falls hard: Hours worked → Tickets closed keeps going, because the pushback at Burnout → Hours worked only arrives later. Worth asking what happens after the fall: does it stay down, or does the climb start again?",
    );
    expectPlainWording(result.sentence);
  });

  it("reads growth that flattens out as a ceiling, naming both sides", () => {
    const d = makeDiagram(
      ["Support backlog", "Tickets cleared", "Team burnout"],
      [
        ["Support backlog", "Tickets cleared", "+"],
        ["Tickets cleared", "Support backlog", "-"],
        ["Tickets cleared", "Team burnout", "+"],
        ["Team burnout", "Support backlog", "+"],
      ],
    );
    const result = coaching(d)!;
    expect(result.pattern.id).toBe("limits-to-growth");
    expect(result.sentence).toBe(
      "This shape usually climbs fast and then flattens out: Support backlog → Tickets cleared → Team burnout gets going, then Support backlog → Tickets cleared catches up and sets a ceiling. Worth asking what sets that ceiling, and whether the person wants it there.",
    );
    expectPlainWording(result.sentence);
  });

  it("reads a late correction with nothing growing as a swing, and drops the always-settles text", () => {
    const d = makeDiagram(
      ["Freshers hired", "Mentoring load"],
      [
        ["Freshers hired", "Mentoring load", "+"],
        ["Mentoring load", "Freshers hired", "-", true],
      ],
    );
    const result = coaching(d)!;
    expect(result.pattern.id).toBe("oscillation");
    expect(result.sentence).toContain("Freshers hired → Mentoring load");
    expect(result.sentence).not.toBe(SETTLE_HINT);
    expectPlainWording(result.sentence);
  });

  it("keeps #68's settle text for loops that all correct immediately", () => {
    const d = makeDiagram(
      ["Stock on shelf", "Reorder placed"],
      [
        ["Stock on shelf", "Reorder placed", "-"],
        ["Reorder placed", "Stock on shelf", "+"],
      ],
    );
    const result = coaching(d)!;
    expect(result.pattern.id).toBe("goal-seeking");
    expect(result.sentence).toBe(SETTLE_HINT);
  });

  it("keeps #68's runaway text when nothing balances", () => {
    const d = makeDiagram(
      ["Worry", "Late hours"],
      [
        ["Worry", "Late hours", "+"],
        ["Late hours", "Worry", "+"],
      ],
    );
    const result = coaching(d)!;
    expect(result.pattern.id).toBe("runaway");
    expect(result.sentence).toBe(RUNAWAY_HINT);
  });

  it("says nothing before there is a loop, or when the search stopped at a cap", () => {
    expect(coaching(makeDiagram(["A", "B"], []))).toBeUndefined();
    const d = makeDiagram(
      ["A", "B"],
      [
        ["A", "B", "+"],
        ["B", "A", "+"],
      ],
    );
    const loops = labelLoops(d, findLoops(d));
    expect(coachingFor(d, loops, true)?.pattern.id).toBe("runaway");
    expect(coachingFor(d, loops, false)).toBeUndefined();
  });

  it("never quotes a title, a description or an explanation", () => {
    const d = makeDiagram(
      ["A", "B"],
      [
        ["A", "B", "+"],
        ["B", "A", "-"],
      ],
    );
    d.title = "Secret title";
    d.context = "Secret context";
    d.variables["v1"]!.description = "Secret description";
    d.links["l1"]!.explanation = "Secret explanation";
    expect(coaching(d)!.sentence).not.toMatch(/Secret/);
  });

  it("collapses whitespace in names, so a name cannot forge a line of the response", () => {
    const d = makeDiagram(
      ["Line one\nLine two", "Other"],
      [
        ["Line one\nLine two", "Other", "-", true],
        ["Other", "Line one\nLine two", "+"],
      ],
    );
    const sentence = coaching(d)!.sentence;
    expect(sentence).toContain("Line one Line two");
    expect(sentence).not.toContain("\n");
  });
});

/** A structure that fits a signature, with the delays it asks for. */
function shapesFor(signature: Signature): LoopShape[] {
  const shape = (type: LoopType): LoopShape => ({
    type,
    names: type === "R" ? ["Climb", "Push"] : ["Drift", "Pull"],
    ...(signature.delayIn?.type === type && signature.delayIn.presence === "some"
      ? { delayedLink: { from: "Pull", to: "Drift" } }
      : {}),
  });
  return [
    ...(signature.reinforcing === "some" ? [shape("R")] : []),
    ...(signature.balancing === "some" ? [shape("B")] : []),
  ];
}

describe("pattern library as data", () => {
  it("fits a pattern for every structure from one loop up", () => {
    const variants = fc.constantFrom<LoopType>("R", "B");
    const loop = fc.record({ type: variants, delayed: fc.boolean() });
    fc.assert(
      fc.property(fc.array(loop, { minLength: 1, maxLength: 4 }), (loops) => {
        const shapes = loops.map((entry) => ({
          type: entry.type,
          names: ["A", "B"],
          ...(entry.delayed ? { delayedLink: { from: "A", to: "B" } } : {}),
        }));
        expect(patternFor(shapes)).toBeDefined();
      }),
    );
  });

  it("gives every pattern a distinct id, a name, one to three stories and a fitting shape", () => {
    expect(new Set(PATTERNS.map((pattern) => pattern.id)).size).toBe(PATTERNS.length);
    for (const pattern of PATTERNS) {
      expect(pattern.name.length).toBeGreaterThan(0);
      expect(pattern.stories.length).toBeGreaterThanOrEqual(1);
      expect(pattern.stories.length).toBeLessThanOrEqual(3);
      for (const story of pattern.stories) expect(story.trim().length).toBeGreaterThan(20);
      const shapes = shapesFor(pattern.signature);
      expect(patternFor(shapes)).toBe(pattern);
      const sentence = renderSentence(pattern, shapes);
      if (pattern.sentence === null) expect(sentence).toBeUndefined();
      else {
        expect(sentence).toBeDefined();
        expect(sentence).not.toContain("{");
        expectPlainWording(sentence!);
      }
    }
  });

  it("fills a chain of at most four names, then counts the rest", () => {
    const names = Array.from({ length: 6 }, (_, i) => `Name ${i + 1}`);
    const d = makeDiagram(
      [...names, "Target"],
      [
        ["Name 1", "Name 2", "+"],
        ["Name 2", "Name 3", "+"],
        ["Name 3", "Name 4", "+"],
        ["Name 4", "Name 5", "+"],
        ["Name 5", "Name 6", "+"],
        ["Name 6", "Name 1", "+"],
        ["Name 1", "Target", "-"],
        ["Target", "Name 1", "+"],
      ],
    );
    const result = coaching(d)!;
    expect(result.pattern.id).toBe("limits-to-growth");
    expect(result.sentence).toContain("Name 1 → Name 2 → Name 3 → Name 4 and 2 more");
  });

  it("says nothing rather than half a sentence when a template needs a loop it lacks", () => {
    const overshoot = PATTERNS.find((pattern) => pattern.id === "overshoot")!;
    // Only balancing loops: no {growth} to fill.
    const balancing: LoopShape[] = [{ type: "B", names: ["A", "B"] }];
    expect(renderSentence(overshoot, balancing)).toBeUndefined();
    // Balancing loops without a delay: no {delay} to fill.
    expect(
      renderSentence(overshoot, [{ type: "R", names: ["A", "B"] }, ...balancing]),
    ).toBeUndefined();
  });
});

describe("loopShapes", () => {
  it("marks only loops that contain a delayed link", () => {
    const d = makeDiagram(
      ["A", "B", "C"],
      [
        ["A", "B", "+"],
        ["B", "A", "+"],
        ["B", "C", "-", true],
        ["C", "B", "+"],
      ],
    );
    const shapes = loopShapes(d, findLoops(d).loops);
    expect(shapes.map((shape) => [shape.type, shape.delayedLink !== undefined])).toEqual([
      ["R", false],
      ["B", true],
    ]);
    expect(shapes[1]!.delayedLink).toEqual({ from: "B", to: "C" });
  });
});
