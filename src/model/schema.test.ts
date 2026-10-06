import { describe, expect, it } from "vitest";
import { FIXED_ID, makeDiagram, T0 } from "@/test/fixtures";
import { createEmptyDiagram, DEFAULT_TITLE } from "./diagram";
import { checkInvariants } from "./invariants";
import { chatEntrySchema, diagramSchema } from "./schema";

describe("diagram schema", () => {
  it("accepts a new empty diagram", () => {
    const d = createEmptyDiagram({ id: FIXED_ID, now: T0 });
    expect(d.title).toBe(DEFAULT_TITLE);
    expect(d.titleSetByUser).toBe(false);
    expect(d.counters).toEqual({ nextVariable: 1, nextLink: 1, nextR: 1, nextB: 1 });
    expect(diagramSchema.safeParse(d).success).toBe(true);
  });

  it("accepts a valid populated diagram", () => {
    const d = makeDiagram(
      ["Births", "Population"],
      [
        ["Births", "Population", "+"],
        ["Population", "Births", "+"],
      ],
    );
    expect(diagramSchema.safeParse(d).success).toBe(true);
  });

  it("rejects names longer than 80 characters", () => {
    const d = makeDiagram(["x".repeat(81)], []);
    expect(diagramSchema.safeParse(d).success).toBe(false);
  });

  it("rejects bends outside -1..1", () => {
    const d = makeDiagram(["A", "B"], [["A", "B", "+"]]);
    d.links.l1!.bend = 1.5;
    expect(diagramSchema.safeParse(d).success).toBe(false);
  });
});

describe("invariants", () => {
  it("reports more than 60 variables", () => {
    const names = Array.from({ length: 61 }, (_, i) => `Var ${i + 1}`);
    expect(checkInvariants(makeDiagram(names, []))).toContainEqual(
      expect.stringContaining("too many variables"),
    );
  });

  it("reports duplicate names, ignoring case and spacing", () => {
    const issues = checkInvariants(makeDiagram(["Wait time", "wait  TIME"], []));
    expect(issues).toContainEqual(expect.stringContaining("duplicate name"));
  });

  it("reports self-links, duplicate pairs and dangling links", () => {
    const d = makeDiagram(["A", "B"], [["A", "B", "+"]]);
    d.links.l2 = { id: "l2", from: "v1", to: "v1", polarity: "+", delay: false };
    d.links.l3 = { id: "l3", from: "v1", to: "v2", polarity: "-", delay: false };
    d.links.l4 = { id: "l4", from: "v1", to: "v9", polarity: "+", delay: false };
    d.counters.nextLink = 5;
    const issues = checkInvariants(d);
    expect(issues).toContainEqual(expect.stringContaining("links to itself"));
    expect(issues).toContainEqual(expect.stringContaining("duplicates"));
    expect(issues).toContainEqual(expect.stringContaining("missing variable"));
  });

  it("reports ids at or above their counter and key/id mismatches", () => {
    const d = makeDiagram(["A"], []);
    d.counters.nextVariable = 1;
    expect(checkInvariants(d)).toContainEqual(expect.stringContaining("counter"));
    const e = makeDiagram(["A"], []);
    e.variables.v5 = { ...e.variables.v1!, id: "v1" };
    expect(checkInvariants(e)).toContainEqual(expect.stringContaining("does not match"));
  });

  it("is applied by diagramSchema", () => {
    const d = makeDiagram(["A", "a"], []);
    expect(diagramSchema.safeParse(d).success).toBe(false);
  });
});

describe("chat entry schema", () => {
  it("accepts a valid entry", () => {
    expect(
      chatEntrySchema.safeParse({ id: FIXED_ID, ts: T0, role: "app", text: "New loop: R1" })
        .success,
    ).toBe(true);
  });
});
