import { describe, expect, it } from "vitest";
import { canonicalJson, stableEqual } from "./stable";

describe("stable equality", () => {
  it("ignores object key order", () => {
    expect(stableEqual({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1 })).toBe(true);
  });

  it("respects array order and values", () => {
    expect(stableEqual([1, 2], [2, 1])).toBe(false);
    expect(stableEqual({ a: 1 }, { a: 2 })).toBe(false);
  });

  it("produces the same string for equal values", () => {
    expect(canonicalJson({ z: [1, { y: 1, x: 2 }] })).toBe('{"z":[1,{"x":2,"y":1}]}');
  });
});
