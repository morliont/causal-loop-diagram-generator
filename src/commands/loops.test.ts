import { describe, expect, it } from "vitest";
import { createEmptyDiagram } from "@/model/diagram";
import type { Diagram } from "@/model/schema";
import { FIXED_ID, T0, T1 } from "@/test/fixtures";
import { applyBatch } from "./apply";

const run = (d: Diagram, commands: unknown[]) => applyBatch(d, commands, { source: "ai", now: T1 });
const empty = () => createEmptyDiagram({ id: FIXED_ID, now: T0 });

const firstDraft = [
  { op: "addVariable", tempId: "t1", name: "Customers" },
  { op: "addVariable", tempId: "t2", name: "Word of mouth" },
  { op: "addLink", from: "t1", to: "t2", polarity: "+" },
  { op: "addLink", from: "t2", to: "t1", polarity: "+" },
  { op: "updateLoop", loop: ["t2", "t1"], name: "Word of mouth spiral" },
];

describe("loops through commands", () => {
  it("creates, numbers and names a loop in one batch using temp ids", () => {
    const { diagram, summary, rejected } = run(empty(), firstDraft);
    expect(rejected).toEqual([]);
    expect(diagram.loops["v1>v2"]).toEqual({ numbers: { R: 1 }, name: "Word of mouth spiral" });
    expect(summary.loops.created).toMatchObject([
      { key: "v1>v2", label: "R1", name: "Word of mouth spiral", type: "R" },
    ]);
  });

  it("rejects a variable list that is not a loop", () => {
    const start = run(empty(), firstDraft.slice(0, 3)).diagram; // only v1 -> v2
    const { rejected } = run(start, [{ op: "updateLoop", loop: ["v1", "v2"], name: "X" }]);
    expect(rejected).toEqual([{ index: 0, reason: "no link from v2 to v1" }]);
  });

  it("rejects a variable list naming the same variable twice", () => {
    const start = run(empty(), firstDraft).diagram;
    const { rejected } = run(start, [{ op: "updateLoop", loop: ["v1", "v2", "v1"], name: "X" }]);
    expect(rejected).toEqual([{ index: 0, reason: "loop lists a variable twice" }]);
  });

  it("reports retyped loops with before and after labels", () => {
    const start = run(empty(), firstDraft).diagram;
    const { summary } = run(start, [{ op: "updateLink", link: "l2", polarity: "-" }]);
    expect(summary.loops.retyped).toHaveLength(1);
    expect(summary.loops.retyped[0]?.before.label).toBe("R1");
    expect(summary.loops.retyped[0]?.after.label).toBe("B1");
    expect(summary.loops.retyped[0]?.after.name).toBe("Word of mouth spiral");
  });

  it("reports broken loops and restores number and name when the loop re-forms", () => {
    const start = run(empty(), firstDraft).diagram;
    const broken = run(start, [{ op: "removeLink", link: "l2" }]);
    expect(broken.summary.loops.broken).toMatchObject([{ key: "v1>v2", label: "R1" }]);
    const restored = run(broken.diagram, [{ op: "addLink", from: "v2", to: "v1", polarity: "+" }]);
    expect(restored.summary.loops.created).toMatchObject([
      { key: "v1>v2", label: "R1", name: "Word of mouth spiral" },
    ]);
  });

  it("orphans the loops through a removed variable", () => {
    const start = run(empty(), firstDraft).diagram;
    const { diagram, summary } = run(start, [{ op: "removeVariable", variable: "v2" }]);
    expect(summary.loops.broken).toHaveLength(1);
    expect(diagram.loops["v1>v2"]?.name).toBe("Word of mouth spiral");
  });

  it("rejects a variable-list name that depends on a rejected variable", () => {
    const { rejected } = run(empty(), [
      { op: "addVariable", tempId: "t1", name: "" },
      { op: "updateLoop", loop: ["t1", "t1"], name: "X" },
    ]);
    expect(rejected).toEqual([
      { index: 0, reason: "name is empty" },
      { index: 1, reason: "depends on rejected command (t1)" },
    ]);
  });

  it("reports loop renames in the change summary", () => {
    const start = run(empty(), firstDraft).diagram;
    const renamed = run(start, [{ op: "updateLoop", loop: "R1", name: "Referral engine" }]);
    expect(renamed.changed).toBe(true);
    expect(renamed.summary.loops.named).toEqual([
      { key: "v1>v2", label: "R1", name: "Referral engine" },
    ]);
    const same = run(renamed.diagram, [{ op: "updateLoop", loop: "R1", name: "Referral engine" }]);
    expect(same.changed).toBe(false);
    expect(same.summary.loops.named).toEqual([]);
  });

  it("reports a loop created and named in one batch as named", () => {
    expect(run(empty(), firstDraft).summary.loops.named).toEqual([
      { key: "v1>v2", label: "R1", name: "Word of mouth spiral" },
    ]);
  });
});

describe("loop names and descriptions", () => {
  const story = "Happy customers bring friends, who become customers too.";

  it("stores a description with the loop type it was written for", () => {
    const start = run(empty(), firstDraft).diagram;
    const { diagram, rejected } = run(start, [
      { op: "updateLoop", loop: "R1", description: `  ${story} ` },
    ]);
    expect(rejected).toEqual([]);
    expect(diagram.loops["v1>v2"]?.description).toEqual({ R: story });
  });

  it("describes a loop created in the same batch by its variables", () => {
    const { diagram, rejected } = run(empty(), [
      ...firstDraft,
      { op: "updateLoop", loop: ["t1", "t2"], description: story },
    ]);
    expect(rejected).toEqual([]);
    expect(diagram.loops["v1>v2"]).toMatchObject({
      name: "Word of mouth spiral",
      description: { R: story },
    });
  });

  it("shows the description only while the loop has that type; flipping back restores it", () => {
    const described = run(run(empty(), firstDraft).diagram, [
      { op: "updateLoop", loop: "R1", description: story },
    ]).diagram;
    const flipped = run(described, [{ op: "updateLink", link: "l2", polarity: "-" }]);
    const loop = flipped.summary.loops.retyped[0]?.after;
    expect(loop?.label).toBe("B1");
    expect(loop?.description).toBeUndefined();
    const back = run(flipped.diagram, [{ op: "updateLink", link: "l2", polarity: "+" }]);
    expect(back.summary.loops.retyped[0]?.after.description).toBe(story);
  });

  it("clears a name or description with an empty text", () => {
    const described = run(run(empty(), firstDraft).diagram, [
      { op: "updateLoop", loop: "R1", description: story },
    ]).diagram;
    const { diagram } = run(described, [
      { op: "updateLoop", loop: "R1", name: "", description: "" },
    ]);
    expect(diagram.loops["v1>v2"]).toEqual({ numbers: { R: 1 } });
  });

  it("files a story under the loop's type after the batch, even if the batch flips it", () => {
    const start = run(empty(), firstDraft).diagram;
    const { diagram, summary } = run(start, [
      { op: "updateLoop", loop: "R1", description: "Unhappy customers warn friends off." },
      { op: "updateLink", link: "l2", polarity: "-" },
    ]);
    expect(diagram.loops["v1>v2"]?.description).toEqual({
      B: "Unhappy customers warn friends off.",
    });
    expect(summary.loops.retyped[0]?.after.description).toBe("Unhappy customers warn friends off.");
    expect(summary.loops.described).toMatchObject([{ label: "B1" }]);
  });

  it("keeps one story per type: writing the B story does not lose the R story", () => {
    let d = run(run(empty(), firstDraft).diagram, [
      { op: "updateLoop", loop: "R1", description: story },
    ]).diagram;
    d = run(d, [{ op: "updateLink", link: "l2", polarity: "-" }]).diagram;
    d = run(d, [{ op: "updateLoop", loop: "B1", description: "Bad news travels." }]).diagram;
    const back = run(d, [{ op: "updateLink", link: "l2", polarity: "+" }]);
    expect(back.summary.loops.retyped[0]?.after.description).toBe(story);
    expect(back.diagram.loops["v1>v2"]?.description).toEqual({ R: story, B: "Bad news travels." });
  });

  it("can rename but not describe a labelled loop that the batch breaks", () => {
    const start = run(empty(), firstDraft).diagram;
    const { rejected, diagram } = run(start, [
      { op: "removeLink", link: "l2" },
      { op: "updateLoop", loop: "R1", name: "Old spiral" },
      { op: "updateLoop", loop: "R1", description: story },
    ]);
    expect(rejected).toEqual([{ index: 2, reason: "the loop no longer exists" }]);
    expect(diagram.loops["v1>v2"]?.name).toBe("Old spiral");
  });

  it("does not leave empty entries behind", () => {
    const start = run(empty(), firstDraft.slice(0, 4)).diagram; // loop exists, no name
    const entry = start.loops["v1>v2"];
    const cleared = run(start, [{ op: "updateLoop", loop: ["v1", "v2"], name: "  " }]);
    expect(cleared.diagram.loops["v1>v2"]).toEqual(entry);
    expect(cleared.changed).toBe(false);
  });

  it("needs a name or a description, and limits the description length", () => {
    const start = run(empty(), firstDraft).diagram;
    const { rejected } = run(start, [
      { op: "updateLoop", loop: "R1" },
      { op: "updateLoop", loop: "R1", description: "x".repeat(501) },
    ]);
    expect(rejected.map((r) => r.index)).toEqual([0, 1]);
    expect(rejected[0]?.reason).toBe("updateLoop needs a name or a description");
  });
});
