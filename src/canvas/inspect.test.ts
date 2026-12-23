import { describe, expect, it } from "vitest";
import { applyBatch } from "@/commands/apply";
import { CAPS } from "@/model/caps";
import { normalizeName } from "@/model/names";
import { buildSampleDiagram } from "@/sample/supportOverload";
import {
  descriptionEdit,
  explanationEdit,
  lockEdit,
  loopDescriptionEdit,
  loopNameEdit,
  loopWalk,
  loopsThrough,
  nameEdit,
  signReading,
} from "./inspect";
import { analyseView } from "./view";

const d = buildSampleDiagram();
const applies = (command: unknown) =>
  applyBatch(d, [command], { source: "user", now: d.updatedAt }).rejected.length === 0;

describe("signReading", () => {
  it("says what + and − mean in words, using the variable names", () => {
    expect(signReading("+", false, "Customers", "Support tickets")).toBe(
      "Same direction: when Customers rises, Support tickets rises; when it falls, Support tickets falls.",
    );
    expect(signReading("-", false, "Customer satisfaction", "Churn")).toBe(
      "Opposite direction: when Customer satisfaction rises, Churn falls; when it falls, Churn rises.",
    );
  });

  it("mentions a delay", () => {
    expect(signReading("+", true, "A", "B")).toBe(
      "Same direction: when A rises, B rises; when it falls, B falls — after a delay.",
    );
  });
});

describe("nameEdit", () => {
  it("builds an updateVariable command with the tidied name", () => {
    expect(nameEdit(d, "v1", "  Active   customers ")).toEqual({
      command: { op: "updateVariable", variable: "v1", name: "Active customers" },
    });
  });

  it("is a no-op for the same name, also when only spacing differs", () => {
    expect(nameEdit(d, "v1", "Customers")).toEqual({ command: null });
    expect(nameEdit(d, "v1", " Customers ")).toEqual({ command: null });
  });

  it("allows changing only the capitals of its own name", () => {
    const edit = nameEdit(d, "v1", "customers");
    expect(edit).toEqual({ command: { op: "updateVariable", variable: "v1", name: "customers" } });
  });

  it("explains empty, duplicate and too long names in plain words", () => {
    expect(nameEdit(d, "v1", "   ")).toEqual({ error: "A variable needs a name." });
    expect(nameEdit(d, "v1", "wait TIME")).toEqual({
      error: "“Wait time” already exists. Variable names must be unique.",
    });
    expect(nameEdit(d, "v1", "x".repeat(CAPS.nameLength + 1))).toEqual({
      error: `Names can be at most ${CAPS.nameLength} characters.`,
    });
  });

  it("agrees with applyBatch both ways, after the same tidying", () => {
    const cases = [
      "New name",
      "  New   name ",
      "customers",
      "   ",
      "wait TIME",
      " Wait  time ",
      "x".repeat(81),
      "é".repeat(80),
      "e\u0301".repeat(80), // decomposed: 160 code units, 80 once normalised
      "Cafe\u0301",
    ];
    for (const raw of cases) {
      const edit = nameEdit(d, "v1", raw);
      const accepted = applies({ op: "updateVariable", variable: "v1", name: normalizeName(raw) });
      expect("error" in edit, raw).toBe(!accepted);
      if (!("error" in edit) && edit.command) expect(applies(edit.command), raw).toBe(true);
    }
  });
});

describe("descriptionEdit and explanationEdit", () => {
  it("trims, clears with an empty text, and skips unchanged text", () => {
    expect(descriptionEdit(d, "v4", "  How happy customers are  ")).toEqual({
      command: { op: "updateVariable", variable: "v4", description: "How happy customers are" },
    });
    const current = d.variables.v4!.description ?? "";
    expect(descriptionEdit(d, "v4", current)).toEqual({ command: null });
    expect(explanationEdit(d, "l4", "")).toEqual(
      d.links.l4!.explanation
        ? { command: { op: "updateLink", link: "l4", explanation: "" } }
        : { command: null },
    );
  });

  it("refuses text over the limit", () => {
    expect(descriptionEdit(d, "v4", "x".repeat(CAPS.descriptionLength + 1))).toEqual({
      error: `Use at most ${CAPS.descriptionLength} characters.`,
    });
    expect(explanationEdit(d, "l4", "x".repeat(CAPS.explanationLength + 1))).toEqual({
      error: `Use at most ${CAPS.explanationLength} characters.`,
    });
  });

  it("produces commands applyBatch accepts", () => {
    const a = descriptionEdit(d, "v4", "Average score in the monthly survey");
    const b = explanationEdit(d, "l4", "Disappointed customers switch to a competitor.");
    if (!("command" in a) || !("command" in b)) throw new Error("expected commands");
    expect(applies(a.command)).toBe(true);
    expect(applies(b.command)).toBe(true);
  });
});

describe("loopWalk", () => {
  const loops = analyseView(d).loops;
  const byName = (name: string) => loops.find((l) => l.name === name)!;

  it("walks a reinforcing loop: the start rises further", () => {
    const walk = loopWalk(d, byName("Burnout spiral"));
    expect(walk.steps.map((s) => `${s.id} ${s.name} ${s.up ? "↑" : "↓"}`)).toEqual([
      "v3 Wait time ↑",
      "v6 Agent stress ↑",
      "v7 Agent turnover ↑",
      "v8 Support capacity ↓",
    ]);
    expect(walk.returns).toMatchObject({ id: "v3", name: "Wait time", up: true, delayed: false });
    expect(walk.steps.map((s) => s.delayed)).toEqual([false, false, true, false]);
    // Each step knows the link that leads into it (the start has none).
    const loop = byName("Burnout spiral");
    expect(walk.steps.map((s) => s.via)).toEqual([undefined, ...loop.links.slice(0, 3)]);
    expect(walk.returns.via).toBe(loop.links[3]);
    expect(walk.verdict).toBe("If Wait time rises, it rises even further.");
    expect(walk.detail).toBe(
      "This loop reinforces itself. One link is delayed, so the effect takes a while to come round.",
    );
  });

  it("walks a balancing loop: the start falls again", () => {
    const walk = loopWalk(d, byName("Customers walk away"));
    expect(walk.steps).toHaveLength(5);
    expect(walk.steps.at(0)).toEqual({ id: "v1", name: "Customers", up: true, delayed: false });
    expect(walk.returns).toMatchObject({ id: "v1", name: "Customers", up: false, delayed: false });
    expect(walk.steps.at(3)).toMatchObject({ name: "Customer satisfaction", delayed: true });
    expect(walk.verdict).toBe("If Customers rises, it eventually falls again.");
    expect(walk.detail).toMatch(/^This loop balances itself\./);
  });
});

describe("loop edits", () => {
  const loop = analyseView(d).loops.find((l) => l.name === "Hiring relief")!;

  it("renames, clears and skips unchanged names, by the loop's variables", () => {
    expect(loopNameEdit(loop, " Relief  valve ")).toEqual({
      command: { op: "updateLoop", loop: loop.variables, name: "Relief valve" },
    });
    expect(loopNameEdit(loop, "Hiring relief")).toEqual({ command: null });
    expect(loopNameEdit(loop, "")).toEqual({
      command: { op: "updateLoop", loop: loop.variables, name: "" },
    });
  });

  it("edits the description and the result applies", () => {
    const edit = loopDescriptionEdit(loop, "When waits grow we hire, and waits shrink again.");
    if (!("command" in edit) || !edit.command) throw new Error("expected a command");
    expect(applies(edit.command)).toBe(true);
    expect(loopDescriptionEdit(loop, "x".repeat(CAPS.descriptionLength + 1))).toEqual({
      error: `Use at most ${CAPS.descriptionLength} characters.`,
    });
  });
});

describe("lockEdit (#72)", () => {
  it("pins and unpins a variable as one ordinary command", () => {
    const edit = lockEdit(d, "v3", true);
    expect(edit).toEqual({ command: { op: "lockVariable", variable: "v3" } });
    const command = "command" in edit ? edit.command : null;
    expect(command !== null && applies(command)).toBe(true);
  });

  it("does nothing when the state already matches, or for an unknown variable", () => {
    expect(lockEdit(d, "v3", false)).toEqual({ command: null });
    const locked = applyBatch(d, [{ op: "lockVariable", variable: "v3" }], {
      source: "user",
      now: d.updatedAt,
    }).diagram;
    expect(lockEdit(locked, "v3", true)).toEqual({ command: null });
    expect(lockEdit(locked, "v3", false)).toEqual({
      command: { op: "unlockVariable", variable: "v3" },
    });
    expect(lockEdit(d, "v99", true)).toEqual({ command: null });
  });
});

describe("loopsThrough", () => {
  const loops = analyseView(d).loops;
  const variable = (name: string) => Object.values(d.variables).find((v) => v.name === name)!.id;

  it("lists every loop a variable is part of, in the legend's order", () => {
    const wait = loopsThrough(loops, "variable", variable("Wait time"));
    expect(wait.map((l) => l.label)).toEqual(loops.map((l) => l.label));
    expect(loopsThrough(loops, "variable", variable("Churn")).map((l) => l.name)).toEqual([
      "Customers walk away",
    ]);
  });

  it("lists the loops a link is part of, and none for a link outside every loop", () => {
    for (const loop of loops)
      for (const link of loop.links) expect(loopsThrough(loops, "link", link)).toContain(loop);
    expect(loopsThrough(loops, "link", "no-such-link")).toEqual([]);
  });
});
