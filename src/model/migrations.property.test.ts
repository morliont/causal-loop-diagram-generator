import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { makeDiagram } from "@/test/fixtures";
import { checkInvariants } from "./invariants";
import { parseDiagram } from "./migrations";

const protoKeys = () => Object.getOwnPropertyNames(Object.prototype).sort();

/** A valid diagram as plain JSON data, with a loop entry. */
function validJson(): Record<string, unknown> {
  const d = makeDiagram(
    ["A", "B"],
    [
      ["A", "B", "+"],
      ["B", "A", "+"],
    ],
  );
  d.loops["v1>v2"] = { numbers: { R: 1 }, name: "Loop" };
  d.counters.nextR = 2;
  return JSON.parse(JSON.stringify(d)) as Record<string, unknown>;
}

const hostileKey = fc.constantFrom(
  "__proto__",
  "constructor",
  "toString",
  "hasOwnProperty",
  "vx",
  "v0",
  "l0",
  "v2>v1",
  "v1>v1",
);

/** Sets an own property, even "__proto__" (as JSON.parse would). */
function setOwn(target: object, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

/** A valid diagram with one field, record entry or record key replaced by hostile data. */
const mutatedDiagram = fc
  .tuple(
    fc.constantFrom(
      "schemaVersion",
      "title",
      "counters",
      "variables",
      "links",
      "loops",
      "variables.v1",
      "links.l1",
      "loops.v1>v2",
      "variables.*",
      "links.*",
      "loops.*",
    ),
    hostileKey,
    fc.oneof(fc.anything(), fc.jsonValue()),
  )
  .map(([path, key, value]) => {
    const d = validJson();
    const [field, entry] = path.split(".") as [string, string | undefined];
    if (entry === undefined) setOwn(d, field, value);
    else {
      const record = d[field] as Record<string, unknown>;
      if (entry === "*") setOwn(record, key, value);
      else setOwn(record, entry, value);
    }
    return d as unknown;
  });

describe("parseDiagram properties", () => {
  it("never throws or pollutes, and only accepts valid diagrams", () => {
    const input = fc.oneof(
      fc.anything(),
      fc.jsonValue(),
      mutatedDiagram,
      fc.string().map((text) => {
        try {
          return JSON.parse(text) as unknown;
        } catch {
          return text;
        }
      }),
    );
    fc.assert(
      fc.property(input, (raw) => {
        const before = protoKeys();
        let result: ReturnType<typeof parseDiagram> | undefined;
        expect(() => (result = parseDiagram(raw))).not.toThrow();
        expect(protoKeys()).toEqual(before);
        if (result?.ok) expect(checkInvariants(result.value)).toEqual([]);
      }),
      { numRuns: 500 },
    );
  });

  it("rejects hostile record keys", () => {
    fc.assert(
      fc.property(fc.constantFrom("variables", "links", "loops"), hostileKey, (field, key) => {
        const d = validJson();
        setOwn(
          d[field] as object,
          key,
          (d[field] as Record<string, unknown>)[Object.keys(d[field] as object)[0]!],
        );
        expect(parseDiagram(d).ok).toBe(false);
      }),
    );
  });
});
