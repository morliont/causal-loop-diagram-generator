import { describe, expect, it } from "vitest";
import { FIXED_ID, makeDiagram, T0 } from "@/test/fixtures";
import { createEmptyDiagram, DEFAULT_TITLE } from "./diagram";
import { CAPS } from "./caps";
import { checkInvariants } from "./invariants";
import { chatEntrySchema, diagramSchema, type Diagram } from "./schema";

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

  it("takes an optional locked flag on a variable (#72), so old diagrams still parse", () => {
    const d = makeDiagram(["A", "B"], [["A", "B", "+"]]);
    expect(d.variables.v1?.locked).toBeUndefined();
    expect(diagramSchema.safeParse(d).success).toBe(true);
    d.variables.v1!.locked = true;
    const parsed = diagramSchema.safeParse(d);
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.variables.v1?.locked).toBe(true);
    // Not a free-form field: only a boolean is a lock.
    (d.variables.v1 as { locked: unknown }).locked = "yes";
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

describe("invariants — loops, names and malformed data", () => {
  /** A diagram with a loop v1>v2 numbered R1. */
  const looped = () => {
    const d = makeDiagram(
      ["A", "B"],
      [
        ["A", "B", "+"],
        ["B", "A", "+"],
      ],
    );
    d.loops["v1>v2"] = { numbers: { R: 1 } };
    d.counters.nextR = 2;
    return d;
  };

  it("accepts a well-formed loop entry", () => {
    expect(checkInvariants(looped())).toEqual([]);
  });

  it("reports more loop entries than the cap", () => {
    const d = makeDiagram([], []);
    for (let i = 1; i <= CAPS.loopEntries + 1; i++) d.loops[`v${i}>v${i + 1000}`] = { numbers: {} };
    expect(checkInvariants(d)).toContainEqual(expect.stringContaining("too many loop entries"));
  });

  it("reports malformed and non-canonical loop keys", () => {
    const d = looped();
    d.loops["v2>v1"] = { numbers: {} };
    d.loops["v1"] = { numbers: {} };
    d.loops["x>y"] = { numbers: {} };
    d.loops["v1>v2>v1"] = { numbers: {} };
    const issues = checkInvariants(d);
    expect(issues).toContain("loop key v2>v1 is not canonical");
    expect(issues).toContain('invalid loop key "v1"');
    expect(issues).toContain('invalid loop key "x>y"');
    expect(issues).toContain("loop v1>v2>v1 repeats a variable");
  });

  it("orders loop keys numerically when checking canonical form", () => {
    const d = makeDiagram([], []);
    d.loops["v2>v10"] = { numbers: {} };
    d.loops["v10>v3"] = { numbers: {} };
    expect(checkInvariants(d)).toEqual(["loop key v10>v3 is not canonical"]);
  });

  it("reports loop numbers at or above their counter and duplicates per type", () => {
    const d = looped();
    d.loops["v1>v3"] = { numbers: { R: 1, B: 1 } };
    d.loops["v2>v3"] = { numbers: { B: 2 } };
    d.counters.nextB = 2;
    const issues = checkInvariants(d);
    expect(issues).toContain("duplicate loop number R1 (v1>v2, v1>v3)");
    expect(issues).toContain("loop v2>v3 number B2 is not below its counter");
    expect(issues.filter((i) => i.includes("B1"))).toEqual([]);
  });

  it("reports names, titles and loop names that are empty or not normalised", () => {
    const d = looped();
    d.variables.v1!.name = " A";
    d.variables.v2!.name = "Be\u0301";
    d.title = "Two  spaces";
    d.loops["v1>v2"]!.name = "";
    const issues = checkInvariants(d);
    expect(issues).toContain("variable v1 name is not normalised");
    expect(issues).toContain("variable v2 name is not normalised");
    expect(issues).toContain("title is not normalised");
    expect(issues).toContain("loop v1>v2 name is empty");
  });

  it("reports malformed record keys instead of throwing", () => {
    const d = makeDiagram(["A"], []);
    d.variables.vx = { id: "vx", name: "X", position: { col: 0, row: 0 } };
    d.links.l0 = { id: "l0", from: "v1", to: "vx", polarity: "+", delay: false };
    d.loops["constructor"] = { numbers: {} };
    let issues: string[] = [];
    expect(() => (issues = checkInvariants(d))).not.toThrow();
    expect(issues).toContain('invalid variable id "vx"');
    expect(issues).toContain('invalid link id "l0"');
    expect(issues).toContain('invalid loop key "constructor"');
  });

  it("never throws on wrongly shaped data", () => {
    const shapes: unknown[] = [
      {},
      { variables: "x", links: 1, loops: null, counters: [] },
      {
        variables: { v1: 5, vx: null },
        links: { l1: { from: 1 } },
        loops: { "v1>v2": { numbers: 3 } },
      },
      { variables: { v1: { id: 1, name: 2 } }, title: 7, counters: { nextVariable: "1" } },
    ];
    for (const shape of shapes) {
      expect(() => checkInvariants(shape as Diagram)).not.toThrow();
    }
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
