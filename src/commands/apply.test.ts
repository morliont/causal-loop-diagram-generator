import { afterEach, describe, expect, it } from "vitest";
import { CAPS } from "@/model/caps";
import { createEmptyDiagram } from "@/model/diagram";
import { diagramSchema, type Diagram } from "@/model/schema";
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
  it("an AI sign flip without a new explanation removes the old one (spec §6)", () => {
    const d = run(abc(), [{ op: "updateLink", link: "l1", explanation: "Old reason" }]).diagram;
    const flip = { op: "updateLink", link: "l1", polarity: "-" };
    expect(run(d, [flip], "ai").diagram.links.l1?.explanation).toBeUndefined();
    expect(
      run(d, [{ ...flip, explanation: "New reason" }], "ai").diagram.links.l1?.explanation,
    ).toBe("New reason");
    // Same sign: not a flip. A user flip keeps the text for the user to revise.
    const same = { op: "updateLink", link: "l1", polarity: "+" };
    expect(run(d, [same], "ai").diagram.links.l1?.explanation).toBe("Old reason");
    expect(run(d, [flip], "user").diagram.links.l1?.explanation).toBe("Old reason");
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
      { op: "updateLoop", loop: "R1", name: "Momentum" },
      { op: "updateLoop", loop: "B7", name: "Nope" },
    ]);
    expect(diagram.loops["v1>v2"]?.name).toBe("Momentum");
    expect(rejected).toEqual([{ index: 1, reason: "unknown loop B7" }]);
  });
});

describe("applyBatch — untrusted references", () => {
  const protoKeys = () => Object.getOwnPropertyNames(Object.prototype).sort();
  const baseline = protoKeys();
  afterEach(() => {
    for (const key of protoKeys()) {
      if (!baseline.includes(key)) delete (Object.prototype as Record<string, unknown>)[key];
    }
  });

  const hostile = ["__proto__", "constructor", "toString", "hasOwnProperty", "vx", "v0", "l0"];

  it.each(hostile)("rejects %s as a variable or link reference without side effects", (ref) => {
    const start = abc();
    const commands = [
      { op: "updateVariable", variable: ref, name: "Hacked" },
      { op: "removeVariable", variable: ref },
      { op: "addLink", from: "v1", to: ref, polarity: "+" },
      { op: "addLink", from: ref, to: "v1", polarity: "+" },
      { op: "updateLink", link: ref, polarity: "-" },
      { op: "removeLink", link: ref },
      { op: "updateLoop", loop: [ref, "v1"], name: "Loop" },
      { op: "moveVariable", variable: ref, position: { col: 1, row: 1 } },
      { op: "setLinkBend", link: ref, bend: 0.5 },
    ];
    for (const source of ["ai", "user"] as const) {
      const result = run(start, commands, source);
      expect(result.rejected.map((r) => r.index)).toEqual(commands.map((_, i) => i));
      expect(result.changed).toBe(false);
      expect(diagramSchema.safeParse(result.diagram).success).toBe(true);
      expect(protoKeys()).toEqual(baseline);
    }
  });

  it("rejects names that exceed the cap only after NFC normalisation", () => {
    const expanding = "क़".repeat(CAPS.nameLength); // each NFC-decomposes to 2 code units
    expect(expanding.normalize("NFC").length).toBeGreaterThan(CAPS.nameLength);
    const start = run(abc(), [{ op: "addLink", from: "v2", to: "v1", polarity: "+" }]).diagram;
    const result = run(start, [
      { op: "addVariable", tempId: "t1", name: expanding },
      { op: "updateVariable", variable: "v1", name: expanding },
      { op: "setTitle", title: expanding.slice(0, CAPS.titleLength) },
      { op: "updateLoop", loop: "R1", name: expanding.slice(0, CAPS.loopNameLength) },
      { op: "updateLoop", loop: ["v1", "v2"], name: expanding.slice(0, CAPS.loopNameLength) },
    ]);
    expect(result.rejected).toEqual([
      { index: 0, reason: `name is too long (max ${CAPS.nameLength})` },
      { index: 1, reason: `name is too long (max ${CAPS.nameLength})` },
      { index: 2, reason: `title is too long (max ${CAPS.titleLength})` },
      { index: 3, reason: `loop name is too long (max ${CAPS.loopNameLength})` },
      { index: 4, reason: `loop name is too long (max ${CAPS.loopNameLength})` },
    ]);
    expect(result.changed).toBe(false);
    expect(diagramSchema.safeParse(result.diagram).success).toBe(true);
  });
});

describe("applyBatch — batch shape and limits", () => {
  it.each([null, undefined, "addVariable", 42, { op: "setContext", text: "x" }])(
    "rejects a non-array batch (%s) without changes",
    (commands) => {
      const start = abc();
      const result = applyBatch(start, commands, { source: "ai", now: T1 });
      expect(result.diagram).toBe(start);
      expect(result.changed).toBe(false);
      expect(result.rejected).toEqual([{ index: 0, reason: "commands must be an array" }]);
    },
  );

  it("rejects a batch over the command cap as a whole", () => {
    const commands = Array.from({ length: CAPS.maxBatchCommands + 1 }, () => ({
      op: "setContext",
      text: "x",
    }));
    const result = run(abc(), commands);
    expect(result.changed).toBe(false);
    expect(result.rejected).toEqual([
      { index: 0, reason: `too many commands (max ${CAPS.maxBatchCommands})` },
    ]);
    expect(run(abc(), commands.slice(1)).changed).toBe(true);
  });

  it("enforces the 150-link cap", () => {
    // 13 variables give 13 * 12 = 156 possible directed links.
    const variables = Array.from({ length: 13 }, (_, i) => ({
      op: "addVariable",
      tempId: `t${i + 1}`,
      name: `Var ${i + 1}`,
    }));
    const links = [];
    for (let from = 1; from <= 13; from++) {
      for (let to = 1; to <= 13; to++) {
        if (from !== to)
          links.push({ op: "addLink", from: `v${from}`, to: `v${to}`, polarity: "+" });
      }
    }
    const withVariables = run(empty(), variables).diagram;
    const { diagram, rejected } = run(withVariables, links.slice(0, CAPS.links + 1));
    expect(Object.keys(diagram.links)).toHaveLength(CAPS.links);
    expect(rejected).toEqual([{ index: CAPS.links, reason: `link limit (${CAPS.links}) reached` }]);
    expect(diagramSchema.safeParse(diagram).success).toBe(true);
  });

  it("poisons the tempId of a malformed addVariable only", () => {
    const { rejected, diagram } = run(empty(), [
      { op: "addVariable", tempId: "t1", name: 5 },
      { op: "removeLink", link: 5, tempId: "t2" },
      { op: "addVariable", tempId: "t2", name: "B" },
      { op: "addVariable", tempId: "t3", name: "C" },
      { op: "addLink", from: "t1", to: "t2", polarity: "+" },
      { op: "addLink", from: "t2", to: "t3", polarity: "+" },
    ]);
    expect(rejected.map((r) => r.index)).toEqual([0, 1, 4]);
    expect(rejected[2]?.reason).toBe("depends on rejected command (t1)");
    expect(Object.keys(diagram.links)).toEqual(["l1"]);
  });
});

/** abc() with v1 (A) locked by the person, and its link l1. */
function abcLocked(): Diagram {
  const result = run(abc(), [{ op: "lockVariable", variable: "v1" }], "user");
  expect(result.rejected).toEqual([]);
  return result.diagram;
}

describe("applyBatch — locked variables (#72)", () => {
  const LOCKED = "variable v1 (A) is locked — build around it";

  it("refuses an AI rename of a locked variable, naming it, and keeps the rest of the batch", () => {
    const { diagram, rejected, changed } = run(abcLocked(), [
      { op: "updateVariable", variable: "v1", name: "Pinned" },
      { op: "addVariable", tempId: "t9", name: "D" },
    ]);
    expect(rejected).toEqual([{ index: 0, reason: LOCKED, locked: ["v1"] }]);
    expect(diagram.variables.v1?.name).toBe("A");
    expect(diagram.variables.v4?.name).toBe("D");
    expect(changed).toBe(true);
  });

  it("refuses an AI description change and an AI removal of a locked variable", () => {
    const describe = run(abcLocked(), [
      { op: "updateVariable", variable: "v1", description: "changed" },
      { op: "removeVariable", variable: "v1" },
    ]);
    expect(describe.rejected).toEqual([
      { index: 0, reason: LOCKED, locked: ["v1"] },
      { index: 1, reason: LOCKED, locked: ["v1"] },
    ]);
    expect(describe.diagram.variables.v1).toMatchObject({ name: "A" });
    expect(describe.diagram.variables.v1?.description).toBeUndefined();
    // Its link l1 survives too, since the variable was never removed.
    expect(describe.diagram.links.l1).toBeDefined();
    expect(describe.changed).toBe(false);
  });

  it("lets the AI build around a locked variable: links from and into it, edits elsewhere", () => {
    const result = run(abcLocked(), [
      { op: "addLink", from: "v1", to: "v3", polarity: "+" },
      { op: "addLink", from: "v3", to: "v1", polarity: "-" },
      { op: "updateVariable", variable: "v2", name: "B renamed" },
    ]);
    expect(result.rejected).toEqual([]);
    expect(result.diagram.links.l2).toMatchObject({ from: "v1", to: "v3" });
    expect(result.diagram.links.l3).toMatchObject({ from: "v3", to: "v1" });
    expect(result.diagram.variables.v2?.name).toBe("B renamed");
  });

  it("binds only the assistant: the person can still rename and remove a locked variable", () => {
    const renamed = run(
      abcLocked(),
      [{ op: "updateVariable", variable: "v1", name: "Mine" }],
      "user",
    );
    expect(renamed.rejected).toEqual([]);
    expect(renamed.diagram.variables.v1).toMatchObject({ name: "Mine", locked: true });

    const removed = run(abcLocked(), [{ op: "removeVariable", variable: "v1" }], "user");
    expect(removed.rejected).toEqual([]);
    expect(removed.diagram.variables.v1).toBeUndefined();
    expect(removed.diagram.links.l1).toBeUndefined();
  });

  it("locks and unlocks through commands, and an unlocked variable can be edited again", () => {
    const locked = run(abc(), [{ op: "lockVariable", variable: "v2" }]);
    expect(locked.rejected).toEqual([]);
    expect(locked.diagram.variables.v2?.locked).toBe(true);
    expect(locked.changed).toBe(true);

    const still = run(locked.diagram, [{ op: "lockVariable", variable: "v2" }]);
    expect(still.rejected).toEqual([]);
    expect(still.changed).toBe(false);

    const unlocked = run(locked.diagram, [{ op: "unlockVariable", variable: "v2" }]);
    expect(unlocked.diagram.variables.v2?.locked).toBeUndefined();
    const edited = run(unlocked.diagram, [{ op: "updateVariable", variable: "v2", name: "Free" }]);
    expect(edited.rejected).toEqual([]);
    expect(edited.diagram.variables.v2?.name).toBe("Free");
  });

  it("rejects lock and unlock on an unknown variable", () => {
    expect(run(abc(), [{ op: "lockVariable", variable: "v9" }]).rejected).toEqual([
      { index: 0, reason: "unknown variable v9" },
    ]);
    expect(run(abc(), [{ op: "unlockVariable", variable: "v9" }]).rejected).toEqual([
      { index: 0, reason: "unknown variable v9" },
    ]);
  });

  it("reports a rename of a locked temp variable created in the same batch as locked", () => {
    // A batch may lock what it just made, then must not rename it.
    const result = run(abc(), [
      { op: "addVariable", tempId: "t9", name: "D" },
      { op: "lockVariable", variable: "t9" },
      { op: "updateVariable", variable: "t9", name: "E" },
    ]);
    expect(result.rejected).toEqual([
      { index: 2, reason: "variable v4 (D) is locked — build around it", locked: ["v4"] },
    ]);
    expect(result.diagram.variables.v4?.name).toBe("D");
  });
});
