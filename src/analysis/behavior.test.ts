import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { behaviorHint, behaviorMode, RUNAWAY_HINT, SETTLE_HINT } from "./behavior";
import type { LoopType } from "./loops";

const loopsOf = (...types: LoopType[]) => types.map((type) => ({ type }));

describe("behaviorMode", () => {
  it("is runaway for one or more reinforcing loops and no balancing loop", () => {
    expect(behaviorMode(loopsOf("R"))).toBe("runaway");
    expect(behaviorMode(loopsOf("R", "R", "R"))).toBe("runaway");
  });

  it("is settle for one or more balancing loops and no reinforcing loop", () => {
    expect(behaviorMode(loopsOf("B"))).toBe("settle");
    expect(behaviorMode(loopsOf("B", "B"))).toBe("settle");
  });

  it("is undefined for a mixed diagram", () => {
    expect(behaviorMode(loopsOf("R", "B"))).toBeUndefined();
    expect(behaviorMode(loopsOf("B", "R", "R"))).toBeUndefined();
  });

  it("is undefined when there are no loops yet", () => {
    expect(behaviorMode([])).toBeUndefined();
  });
});

describe("behaviorHint", () => {
  it("flags an all-reinforcing diagram as running away", () => {
    expect(behaviorHint(loopsOf("R"))).toBe(RUNAWAY_HINT);
    expect(behaviorHint(loopsOf("R", "R"))).toBe(RUNAWAY_HINT);
  });

  it("flags an all-balancing diagram as always settling", () => {
    expect(behaviorHint(loopsOf("B"))).toBe(SETTLE_HINT);
    expect(behaviorHint(loopsOf("B", "B", "B"))).toBe(SETTLE_HINT);
  });

  it("is silent for a mixed diagram", () => {
    expect(behaviorHint(loopsOf("R", "B"))).toBeUndefined();
    expect(behaviorHint(loopsOf("B", "R", "B", "R"))).toBeUndefined();
  });

  it("is silent with no loops", () => {
    expect(behaviorHint([])).toBeUndefined();
  });

  it("is silent when the loop search stopped at a cap", () => {
    expect(behaviorHint(loopsOf("R", "R"), false)).toBeUndefined();
    expect(behaviorHint(loopsOf("B"), false)).toBeUndefined();
  });

  it("names the same mode whatever the loop order", () => {
    expect(behaviorMode(loopsOf("R", "R", "R"))).toBe(behaviorMode(loopsOf("R")));
    expect(behaviorMode(loopsOf("B", "B"))).toBe(behaviorMode(loopsOf("B")));
  });
});

describe("behaviorHint invariants", () => {
  const loopType = fc.constantFrom<LoopType>("R", "B");

  it("returns exactly the hint for the one type present, and nothing for a mixed or empty diagram", () => {
    fc.assert(
      fc.property(fc.array(loopType, { maxLength: 12 }), (types) => {
        const hint = behaviorHint(loopsOf(...types));
        const reinforcing = types.includes("R");
        const balancing = types.includes("B");
        if (reinforcing && balancing) expect(hint).toBeUndefined();
        else if (reinforcing) expect(hint).toBe(RUNAWAY_HINT);
        else if (balancing) expect(hint).toBe(SETTLE_HINT);
        else expect(hint).toBeUndefined();
      }),
    );
  });

  it("ignores the order of the loops", () => {
    fc.assert(
      fc.property(fc.array(loopType, { maxLength: 12 }), (types) => {
        const forward = behaviorHint(loopsOf(...types));
        const backward = behaviorHint(loopsOf(...[...types].reverse()));
        expect(backward).toBe(forward);
      }),
    );
  });

  it("is silent whenever the analysis is marked incomplete", () => {
    fc.assert(
      fc.property(fc.array(loopType, { maxLength: 12 }), (types) => {
        expect(behaviorHint(loopsOf(...types), false)).toBeUndefined();
      }),
    );
  });
});
