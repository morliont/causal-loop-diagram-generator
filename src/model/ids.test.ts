import { describe, expect, it } from "vitest";
import { compareIds, idNumber, LINK_ID, LOOP_LABEL, TEMP_ID, VAR_ID } from "./ids";

describe("ids", () => {
  it("matches the id patterns", () => {
    expect(VAR_ID.test("v1")).toBe(true);
    expect(VAR_ID.test("v10")).toBe(true);
    expect(VAR_ID.test("v0")).toBe(false);
    expect(VAR_ID.test("l1")).toBe(false);
    expect(LINK_ID.test("l7")).toBe(true);
    expect(TEMP_ID.test("t3")).toBe(true);
    expect(TEMP_ID.test("v3")).toBe(false);
    expect(LOOP_LABEL.test("R2")).toBe(true);
    expect(LOOP_LABEL.test("B10")).toBe(true);
    expect(LOOP_LABEL.test("X1")).toBe(false);
  });

  it("orders ids numerically, not alphabetically", () => {
    expect(["v10", "v2", "v1"].sort(compareIds)).toEqual(["v1", "v2", "v10"]);
  });

  it("extracts the number and rejects malformed ids", () => {
    expect(idNumber("l42")).toBe(42);
    expect(() => idNumber("vx")).toThrow();
  });
});
