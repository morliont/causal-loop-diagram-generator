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
  { op: "nameLoop", loop: ["t2", "t1"], name: "Word of mouth spiral" },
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
    const { rejected } = run(start, [{ op: "nameLoop", loop: ["v1", "v2"], name: "X" }]);
    expect(rejected).toEqual([{ index: 0, reason: "no link from v2 to v1" }]);
  });

  it("rejects a variable list naming the same variable twice", () => {
    const start = run(empty(), firstDraft).diagram;
    const { rejected } = run(start, [{ op: "nameLoop", loop: ["v1", "v2", "v1"], name: "X" }]);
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
      { op: "nameLoop", loop: ["t1", "t1"], name: "X" },
    ]);
    expect(rejected).toEqual([
      { index: 0, reason: "name is empty" },
      { index: 1, reason: "depends on rejected command (t1)" },
    ]);
  });

  it("reports loop renames in the change summary", () => {
    const start = run(empty(), firstDraft).diagram;
    const renamed = run(start, [{ op: "nameLoop", loop: "R1", name: "Referral engine" }]);
    expect(renamed.changed).toBe(true);
    expect(renamed.summary.loops.named).toEqual([
      { key: "v1>v2", label: "R1", name: "Referral engine" },
    ]);
    const same = run(renamed.diagram, [{ op: "nameLoop", loop: "R1", name: "Referral engine" }]);
    expect(same.changed).toBe(false);
    expect(same.summary.loops.named).toEqual([]);
  });

  it("reports a loop created and named in one batch as named", () => {
    expect(run(empty(), firstDraft).summary.loops.named).toEqual([
      { key: "v1>v2", label: "R1", name: "Word of mouth spiral" },
    ]);
  });
});
