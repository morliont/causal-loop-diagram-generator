import { describe, expect, it } from "vitest";
import { applyBatch } from "@/commands/apply";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { loopNote } from "./notes";

const d = buildSampleDiagram();
const summaryOf = (commands: unknown[]) =>
  applyBatch(d, commands, { source: "user", now: d.updatedAt }).summary;
const linkBetween = (from: string, to: string) =>
  Object.values(d.links).find((l) => l.from === from && l.to === to)!.id;

describe("loopNote", () => {
  it("says nothing when no loop changed", () => {
    expect(
      loopNote(summaryOf([{ op: "updateVariable", variable: "v1", name: "Users" }])),
    ).toBeNull();
  });

  it("names a broken loop", () => {
    const note = loopNote(summaryOf([{ op: "removeLink", link: linkBetween("v6", "v7") }]));
    expect(note).toBe("Loop R1 Burnout spiral is broken.");
  });

  it("lists several broken loops", () => {
    expect(loopNote(summaryOf([{ op: "removeVariable", variable: "v8" }]))).toBe(
      "Loops R1 Burnout spiral and B2 Hiring relief are broken.",
    );
  });

  it("announces a new loop by its label", () => {
    const note = loopNote(
      summaryOf([{ op: "addLink", from: "v6", to: "v3", polarity: "+" }]), // stress -> wait time
    );
    expect(note).toBe("New loop: R2.");
  });

  it("explains a loop that changed type", () => {
    const note = loopNote(
      summaryOf([{ op: "updateLink", link: linkBetween("v4", "v5"), polarity: "+" }]),
    );
    expect(note).toBe("Loop B1 Customers walk away is now reinforcing (R2).");
  });
});
