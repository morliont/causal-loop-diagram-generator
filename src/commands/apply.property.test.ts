import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { findLoops } from "@/analysis/loops";
import { labelLoops } from "@/analysis/numbering";
import { createEmptyDiagram } from "@/model/diagram";
import { checkInvariants } from "@/model/invariants";
import { diagramSchema, type Diagram } from "@/model/schema";
import { FIXED_ID, T0, T1 } from "@/test/fixtures";
import { applyBatch } from "./apply";

const varRef = fc.oneof(
  fc.integer({ min: 1, max: 8 }).map((n) => `v${n}`),
  fc.integer({ min: 1, max: 4 }).map((n) => `t${n}`),
);
const linkRef = fc.integer({ min: 1, max: 12 }).map((n) => `l${n}`);
const shortName = fc.constantFrom("A", "B", "C", "D", "a", " b ", "Wait time", "");

const commandArb = fc.oneof(
  fc.record({
    op: fc.constant("addVariable"),
    tempId: fc.integer({ min: 1, max: 4 }).map((n) => `t${n}`),
    name: shortName,
  }),
  fc.record({ op: fc.constant("updateVariable"), variable: varRef, name: shortName }),
  fc.record({ op: fc.constant("removeVariable"), variable: varRef }),
  fc.record({
    op: fc.constant("addLink"),
    from: varRef,
    to: varRef,
    polarity: fc.constantFrom("+", "-"),
  }),
  fc.record({ op: fc.constant("updateLink"), link: linkRef, polarity: fc.constantFrom("+", "-") }),
  fc.record({ op: fc.constant("removeLink"), link: linkRef }),
  fc.record({
    op: fc.constant("nameLoop"),
    loop: fc.oneof(
      fc.constantFrom("R1", "R2", "B1"),
      fc.array(varRef, { minLength: 2, maxLength: 4 }),
    ),
    name: fc.constantFrom("Growth", "Limit"),
  }),
);

const batchesArb = fc.array(fc.array(commandArb, { maxLength: 8 }), { minLength: 1, maxLength: 6 });

function runAll(batches: unknown[][]): Diagram[] {
  let d = createEmptyDiagram({ id: FIXED_ID, now: T0 });
  const history = [d];
  for (const batch of batches) {
    d = applyBatch(d, batch, { source: "ai", now: T1 }).diagram;
    history.push(d);
  }
  return history;
}

describe("applyBatch properties", () => {
  it("never produces a diagram that breaks the schema or invariants", () => {
    fc.assert(
      fc.property(batchesArb, (batches) => {
        for (const d of runAll(batches)) {
          expect(checkInvariants(d)).toEqual([]);
          expect(diagramSchema.safeParse(d).success).toBe(true);
        }
      }),
    );
  });

  it("never reuses a removed variable or link id", () => {
    fc.assert(
      fc.property(batchesArb, (batches) => {
        const ids = (d: Diagram) => [...Object.keys(d.variables), ...Object.keys(d.links)];
        const removed = new Set<string>();
        let previous: Diagram | undefined;
        for (const d of runAll(batches)) {
          for (const id of ids(d)) expect(removed.has(id)).toBe(false);
          if (previous) {
            const current = new Set(ids(d));
            for (const id of ids(previous)) if (!current.has(id)) removed.add(id);
          }
          previous = d;
        }
      }),
    );
  });

  it("gives every current loop a label of its current type", () => {
    fc.assert(
      fc.property(batchesArb, (batches) => {
        const d = runAll(batches).at(-1)!;
        for (const loop of labelLoops(d, findLoops(d))) {
          expect(loop.label).toMatch(new RegExp(`^${loop.type}[1-9]\\d*$`));
        }
      }),
    );
  });

  it("leaves the input diagram untouched", () => {
    fc.assert(
      fc.property(batchesArb, (batches) => {
        const history = runAll(batches.slice(0, -1));
        const before = history.at(-1)!;
        const snapshot = structuredClone(before);
        applyBatch(before, batches.at(-1)!, { source: "ai", now: T1 });
        expect(before).toEqual(snapshot);
      }),
    );
  });
});
