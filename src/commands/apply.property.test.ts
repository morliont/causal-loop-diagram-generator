import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { findLoops } from "@/analysis/loops";
import { labelLoops } from "@/analysis/numbering";
import { CAPS } from "@/model/caps";
import { createEmptyDiagram } from "@/model/diagram";
import { checkInvariants } from "@/model/invariants";
import { diagramSchema, type Diagram } from "@/model/schema";
import { FIXED_ID, T0, T1 } from "@/test/fixtures";
import { applyBatch } from "./apply";

/** Keys that exist on Object.prototype or break id parsing. */
const hostileRef = fc.constantFrom(
  "__proto__",
  "constructor",
  "toString",
  "hasOwnProperty",
  "vx",
  "v0",
  "l0",
  "t0",
  "",
);
const varRef = fc.oneof(
  { arbitrary: fc.integer({ min: 1, max: 8 }).map((n) => `v${n}`), weight: 4 },
  { arbitrary: fc.integer({ min: 1, max: 4 }).map((n) => `t${n}`), weight: 4 },
  { arbitrary: hostileRef, weight: 1 },
);
const linkRef = fc.oneof(
  { arbitrary: fc.integer({ min: 1, max: 12 }).map((n) => `l${n}`), weight: 8 },
  { arbitrary: hostileRef, weight: 1 },
);
/** NFC turns each U+0958 into two code units, so this is 160 long once normalised. */
const nfcExpanding = "\u0958".repeat(CAPS.nameLength);
const shortName = fc.constantFrom("A", "B", "C", "D", "a", " b ", "Wait time", "", nfcExpanding);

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
    op: fc.constant("updateLoop"),
    loop: fc.oneof(
      fc.constantFrom("R1", "R2", "B1"),
      fc.array(varRef, { minLength: 2, maxLength: 4 }),
    ),
    name: fc.constantFrom("Growth", "Limit", nfcExpanding),
  }),
  fc.record({ op: fc.constant("setTitle"), title: shortName }),
);

/** Hostile command objects with own "__proto__" keys, as JSON.parse produces them. */
const protoCommand = fc
  .constantFrom(
    '{"op":"updateLink","link":"l1","__proto__":{"polarity":"-"}}',
    '{"__proto__":{"op":"addVariable","tempId":"t1","name":"P"}}',
    '{"op":"addVariable","tempId":"t1","name":"P","__proto__":{"description":"x"}}',
  )
  .map((text) => JSON.parse(text) as unknown);

const hostileCommandArb = fc.oneof(
  { arbitrary: commandArb, weight: 6 },
  { arbitrary: protoCommand, weight: 1 },
  { arbitrary: fc.anything(), weight: 1 },
);

const batchesArb = fc.array(fc.array(hostileCommandArb, { maxLength: 8 }), {
  minLength: 1,
  maxLength: 6,
});

const protoKeys = () => Object.getOwnPropertyNames(Object.prototype).sort();

function expectValid(d: Diagram): void {
  expect(checkInvariants(d)).toEqual([]);
  expect(diagramSchema.safeParse(d).success).toBe(true);
  expect(Object.keys(d.variables).length).toBeLessThanOrEqual(CAPS.variables);
  expect(Object.keys(d.links).length).toBeLessThanOrEqual(CAPS.links);
  expect(Object.keys(d.loops).length).toBeLessThanOrEqual(CAPS.loopEntries);
}

/** A small diagram with a loop, to give hostile batches something to hit. */
function seeded(): Diagram {
  return applyBatch(
    createEmptyDiagram({ id: FIXED_ID, now: T0 }),
    [
      { op: "addVariable", tempId: "t1", name: "A" },
      { op: "addVariable", tempId: "t2", name: "B" },
      { op: "addLink", from: "t1", to: "t2", polarity: "+" },
      { op: "addLink", from: "t2", to: "t1", polarity: "-" },
    ],
    { source: "user", now: T1 },
  ).diagram;
}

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
        const before = protoKeys();
        for (const d of runAll(batches)) expectValid(d);
        expect(protoKeys()).toEqual(before);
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

  it("survives arbitrary values as the command batch", () => {
    const start = seeded();
    const anyBatch = fc.oneof(
      fc.anything(),
      fc.jsonValue(),
      fc.array(fc.anything()),
      fc.array(fc.jsonValue()),
      fc.array(hostileCommandArb, { maxLength: 20 }),
    );
    fc.assert(
      fc.property(anyBatch, fc.constantFrom("ai" as const, "user" as const), (batch, source) => {
        const before = protoKeys();
        const snapshot = structuredClone(start);
        const result = applyBatch(start, batch, { source, now: T1 });
        expect(protoKeys()).toEqual(before);
        expect(start).toEqual(snapshot);
        expectValid(result.diagram);
        if (!result.changed) expect(result.diagram).toBe(start);
      }),
    );
  });
});
