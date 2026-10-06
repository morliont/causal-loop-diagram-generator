import { describe, expect, it } from "vitest";
import { createEmptyDiagram } from "@/model/diagram";
import type { Diagram } from "@/model/schema";
import { FIXED_ID, T0, T1 } from "@/test/fixtures";
import { applyBatch, type Source } from "./apply";

const empty = () => createEmptyDiagram({ id: FIXED_ID, now: T0 });
const run = (d: Diagram, commands: unknown[], source: Source = "ai") =>
  applyBatch(d, commands, { source, now: T1 });

/** Diagram with variables A (v1), B (v2), C (v3) and link A->B (l1). */
function abc(): Diagram {
  const result = run(empty(), [
    { op: "addVariable", tempId: "t1", name: "A" },
    { op: "addVariable", tempId: "t2", name: "B" },
    { op: "addVariable", tempId: "t3", name: "C" },
    { op: "addLink", from: "t1", to: "t2", polarity: "+" },
  ]);
  expect(result.rejected).toEqual([]);
  return result.diagram;
}

describe("applyBatch — variables", () => {
  it("adds variables with sequential ids and normalised names", () => {
    const { diagram, summary, changed } = run(empty(), [
      { op: "addVariable", tempId: "t1", name: "  Wait   time " },
      { op: "addVariable", tempId: "t2", name: "Support tickets", description: "Open tickets" },
    ]);
    expect(changed).toBe(true);
    expect(diagram.variables.v1).toEqual({
      id: "v1",
      name: "Wait time",
      position: { col: 0, row: 0 },
    });
    expect(diagram.variables.v2?.description).toBe("Open tickets");
    expect(diagram.counters.nextVariable).toBe(3);
    expect(diagram.updatedAt).toBe(T1);
    expect(summary.variables.added).toEqual(["v1", "v2"]);
  });

  it("rejects duplicate names, pointing to the existing variable", () => {
    const { rejected } = run(abc(), [{ op: "addVariable", tempId: "t1", name: " b " }]);
    expect(rejected).toEqual([{ index: 0, reason: "name exists as v2" }]);
  });

  it("requires a tempId from the AI but not from the user", () => {
    expect(run(empty(), [{ op: "addVariable", name: "A" }], "ai").rejected[0]?.reason).toBe(
      "tempId is required",
    );
    expect(run(empty(), [{ op: "addVariable", name: "A" }], "user").rejected).toEqual([]);
  });

  it("rejects a duplicate tempId without invalidating the first one", () => {
    const { diagram, rejected } = run(empty(), [
      { op: "addVariable", tempId: "t1", name: "A" },
      { op: "addVariable", tempId: "t1", name: "B" },
      { op: "addVariable", tempId: "t2", name: "C" },
      { op: "addLink", from: "t1", to: "t2", polarity: "+" },
    ]);
    expect(rejected).toEqual([{ index: 1, reason: "duplicate tempId t1" }]);
    expect(Object.values(diagram.links)).toHaveLength(1);
  });

  it("rejects commands that depend on a rejected addVariable", () => {
    const { rejected } = run(abc(), [
      { op: "addVariable", tempId: "t1", name: "A" },
      { op: "addLink", from: "t1", to: "v2", polarity: "+" },
    ]);
    expect(rejected).toEqual([
      { index: 0, reason: "name exists as v1" },
      { index: 1, reason: "depends on rejected command (t1)" },
    ]);
  });

  it("renames and edits descriptions; an empty description removes it", () => {
    const start = run(abc(), [{ op: "updateVariable", variable: "v1", description: "x" }]).diagram;
    const { diagram, summary } = run(start, [
      { op: "updateVariable", variable: "v1", name: "Alpha", description: "" },
    ]);
    expect(diagram.variables.v1).toEqual({ id: "v1", name: "Alpha", position: { col: 0, row: 0 } });
    expect(summary.variables.updated).toEqual(["v1"]);
  });

  it("allows changing only the capitalisation of a variable's own name", () => {
    expect(run(abc(), [{ op: "updateVariable", variable: "v1", name: "a" }]).rejected).toEqual([]);
  });

  it("removes a variable together with its links", () => {
    const { diagram, summary } = run(abc(), [{ op: "removeVariable", variable: "v2" }]);
    expect(diagram.variables.v2).toBeUndefined();
    expect(diagram.links.l1).toBeUndefined();
    expect(summary.variables.removed).toEqual(["v2"]);
    expect(summary.links.removed).toEqual(["l1"]);
  });

  it("rejects commands on a variable removed earlier in the same batch", () => {
    const { rejected } = run(empty(), [
      { op: "addVariable", tempId: "t1", name: "A" },
      { op: "removeVariable", variable: "t1" },
      { op: "updateVariable", variable: "t1", name: "B" },
    ]);
    expect(rejected).toEqual([{ index: 2, reason: "unknown variable v1" }]);
  });

  it("never reuses ids", () => {
    let d = run(abc(), [{ op: "removeVariable", variable: "v3" }]).diagram;
    d = run(d, [{ op: "addVariable", tempId: "t1", name: "D" }]).diagram;
    expect(Object.keys(d.variables)).toEqual(["v1", "v2", "v4"]);
  });

  it("enforces the 60-variable cap", () => {
    const commands = Array.from({ length: 61 }, (_, i) => ({
      op: "addVariable",
      tempId: `t${i + 1}`,
      name: `Var ${i + 1}`,
    }));
    const { diagram, rejected } = run(empty(), commands);
    expect(Object.keys(diagram.variables)).toHaveLength(60);
    expect(rejected).toEqual([{ index: 60, reason: "variable limit (60) reached" }]);
  });
});

describe("applyBatch — links", () => {
  it("adds links between existing variables", () => {
    const { diagram } = run(abc(), [
      { op: "addLink", from: "v2", to: "v3", polarity: "-", delay: true, explanation: "Why" },
    ]);
    expect(diagram.links.l2).toEqual({
      id: "l2",
      from: "v2",
      to: "v3",
      polarity: "-",
      delay: true,
      explanation: "Why",
    });
  });

  it("rejects self-links, duplicates and unknown variables but allows the reverse direction", () => {
    const { rejected, diagram } = run(abc(), [
      { op: "addLink", from: "v1", to: "v1", polarity: "+" },
      { op: "addLink", from: "v1", to: "v2", polarity: "-" },
      { op: "addLink", from: "v1", to: "v9", polarity: "+" },
      { op: "addLink", from: "v2", to: "v1", polarity: "+" },
    ]);
    expect(rejected).toEqual([
      { index: 0, reason: "a variable cannot link to itself" },
      { index: 1, reason: "link exists as l1" },
      { index: 2, reason: "unknown variable v9" },
    ]);
    expect(diagram.links.l2).toMatchObject({ from: "v2", to: "v1" });
  });

  it("updates and removes links", () => {
    let d = run(abc(), [
      { op: "updateLink", link: "l1", polarity: "-", delay: true, explanation: "x" },
    ]).diagram;
    expect(d.links.l1).toMatchObject({ polarity: "-", delay: true, explanation: "x" });
    d = run(d, [{ op: "updateLink", link: "l1", explanation: "" }]).diagram;
    expect(d.links.l1?.explanation).toBeUndefined();
    const result = run(d, [
      { op: "removeLink", link: "l1" },
      { op: "removeLink", link: "l1" },
    ]);
    expect(result.diagram.links.l1).toBeUndefined();
    expect(result.rejected).toEqual([{ index: 1, reason: "unknown link l1" }]);
  });
});

describe("applyBatch — context, title and user-only commands", () => {
  it("sets the context", () => {
    const { diagram, summary } = run(abc(), [{ op: "setContext", text: "Overloaded support" }]);
    expect(diagram.context).toBe("Overloaded support");
    expect(summary.contextChanged).toBe(true);
  });

  it("lets the AI set the title only until the user has set it", () => {
    let d = run(abc(), [{ op: "setTitle", title: "Support" }]).diagram;
    expect(d.title).toBe("Support");
    expect(d.titleSetByUser).toBe(false);
    d = run(d, [{ op: "setTitle", title: "Mine" }], "user").diagram;
    expect(d.titleSetByUser).toBe(true);
    const result = run(d, [{ op: "setTitle", title: "AI title" }]);
    expect(result.rejected[0]?.reason).toBe("the title was set by the user");
    expect(result.diagram.title).toBe("Mine");
  });

  it("refuses moveVariable and setLinkBend from the AI but accepts them from the user", () => {
    const commands = [
      { op: "moveVariable", variable: "v1", position: { col: 4, row: 2 } },
      { op: "setLinkBend", link: "l1", bend: -0.3 },
    ];
    expect(run(abc(), commands, "ai").rejected.map((r) => r.reason)).toEqual([
      "moveVariable is not available to the AI",
      "setLinkBend is not available to the AI",
    ]);
    const { diagram } = run(abc(), commands, "user");
    expect(diagram.variables.v1?.position).toEqual({ col: 4, row: 2 });
    expect(diagram.links.l1?.bend).toBe(-0.3);
  });
});

describe("applyBatch — batch semantics", () => {
  it("applies the valid subset of an AI batch", () => {
    const { diagram, rejected } = run(abc(), [
      { op: "addLink", from: "v2", to: "v3", polarity: "+" },
      { op: "removeLink", link: "l99" },
    ]);
    expect(diagram.links.l2).toBeDefined();
    expect(rejected).toHaveLength(1);
  });

  it("applies a user batch all-or-nothing", () => {
    const start = abc();
    const result = run(
      start,
      [
        { op: "addLink", from: "v2", to: "v3", polarity: "+" },
        { op: "removeLink", link: "l99" },
      ],
      "user",
    );
    expect(result.diagram).toBe(start);
    expect(result.changed).toBe(false);
    expect(result.rejected).toEqual([{ index: 1, reason: "unknown link l99" }]);
  });

  it("rejects malformed commands with a readable reason", () => {
    const { rejected } = run(abc(), [{ op: "addLink", from: "v1" }, { op: "explode" }]);
    expect(rejected).toHaveLength(2);
    expect(rejected[0]?.reason).toContain("to");
  });

  it("returns the original diagram unchanged when nothing changes", () => {
    const start = abc();
    const result = run(start, [{ op: "setContext", text: "" }]);
    expect(result.changed).toBe(false);
    expect(result.diagram).toBe(start);
  });

  it("does not mutate the input diagram", () => {
    const start = abc();
    const snapshot = structuredClone(start);
    run(start, [{ op: "removeVariable", variable: "v1" }]);
    expect(start).toEqual(snapshot);
  });

  it("names an existing loop by its label and rejects unknown labels", () => {
    const start = run(abc(), [{ op: "addLink", from: "v2", to: "v1", polarity: "+" }]).diagram;
    const { diagram, rejected } = run(start, [
      { op: "nameLoop", loop: "R1", name: "Momentum" },
      { op: "nameLoop", loop: "B7", name: "Nope" },
    ]);
    expect(diagram.loops["v1>v2"]?.name).toBe("Momentum");
    expect(rejected).toEqual([{ index: 1, reason: "unknown loop B7" }]);
  });
});
