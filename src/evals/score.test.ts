import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { nameSimilarity, scoreRun, type EvalCase, type EvalRun } from "./score";

const thermostat: EvalCase = {
  id: "00-test",
  title: "Thermostat",
  source: "test",
  difficulty: "easy",
  description: "",
  expected: {
    variables: [
      { key: "temp", name: "Room temperature", synonyms: ["temperature"], core: true },
      { key: "gap", name: "Temperature gap", synonyms: ["difference from setting"], core: true },
      { key: "heat", name: "Heating output", synonyms: ["heat from furnace"], core: true },
    ],
    links: [
      { from: "temp", to: "gap", polarity: "-", delay: false, core: true },
      { from: "gap", to: "heat", polarity: "+", delay: false, core: true },
      { from: "heat", to: "temp", polarity: "+", delay: true, core: true },
    ],
    loops: [{ variables: ["temp", "gap", "heat"], type: "B", core: true, story: "" }],
  },
  notes: "",
};

const run = (commands: unknown[] | null): EvalRun => ({
  caseId: "00-test",
  model: "test",
  reply: "",
  commands,
});

describe("nameSimilarity", () => {
  it("ignores case, plural s and small words", () => {
    expect(nameSimilarity("Room Temperature", "room temperatures")).toBe(1);
    expect(nameSimilarity("Temperature of the room", "Room temperature")).toBe(1);
    expect(nameSimilarity("Heating output", "Wait time")).toBe(0);
  });
});

describe("scoreRun", () => {
  it("scores a perfect draft as perfect, and a wrong sign as a sign error", () => {
    const commands = (sign: "+" | "-") => [
      { op: "addVariable", tempId: "t1", name: "Temperature" },
      { op: "addVariable", tempId: "t2", name: "Difference from setting" },
      { op: "addVariable", tempId: "t3", name: "Heat from furnace" },
      { op: "addLink", from: "t1", to: "t2", polarity: sign },
      { op: "addLink", from: "t2", to: "t3", polarity: "+" },
      { op: "addLink", from: "t3", to: "t1", polarity: "+", delay: true },
    ];
    const good = scoreRun(thermostat, run(commands("-")));
    expect(good).toMatchObject({
      valid: true,
      variables: 3,
      coreVariables: 1,
      coreLinks: 1,
      signs: 1,
      delays: 1,
      coreLoops: 1,
      loopTypes: 1,
    });
    const flipped = scoreRun(thermostat, run(commands("+")));
    expect(flipped.signs).toBeCloseTo(2 / 3);
    expect(flipped.loopTypes).toBe(0);
  });

  it("reports rejected commands and a question instead of a draft", () => {
    const bad = scoreRun(
      thermostat,
      run([
        { op: "addVariable", tempId: "t1", name: "Temperature" },
        { op: "addLink", from: "t1", to: "t9", polarity: "+" },
      ]),
    );
    expect(bad.valid).toBe(false);
    expect(bad.rejected).toHaveLength(1);
    expect(bad.coreVariables).toBeCloseTo(1 / 3);
    expect(scoreRun(thermostat, run(null))).toMatchObject({ valid: false, variables: 0 });
  });

  it("accepts extra variables in between, multiplying their signs", () => {
    const s = scoreRun(
      thermostat,
      run([
        { op: "addVariable", tempId: "t1", name: "Temperature" },
        { op: "addVariable", tempId: "t2", name: "Difference from setting" },
        { op: "addVariable", tempId: "t3", name: "Heat from furnace" },
        { op: "addVariable", tempId: "t4", name: "Radiator warmth" },
        { op: "addLink", from: "t1", to: "t2", polarity: "-" },
        { op: "addLink", from: "t2", to: "t3", polarity: "+" },
        { op: "addLink", from: "t3", to: "t4", polarity: "+", delay: true },
        { op: "addLink", from: "t4", to: "t1", polarity: "+" },
      ]),
    );
    expect(s).toMatchObject({ coreLinks: 1, signs: 1, delays: 1, coreLoops: 1, loopTypes: 1 });
  });
});

describe("scoreRun on a case with a locked starting diagram (#72)", () => {
  const lockedCase: EvalCase = {
    id: "11-test",
    title: "Rebuild around a pinned variable",
    source: "test",
    difficulty: "medium",
    description: "",
    start: {
      title: "Support backlog",
      commands: [
        { op: "addVariable", tempId: "t1", name: "Wait time", description: "Days to first reply" },
        { op: "addVariable", tempId: "t2", name: "Open tickets", description: "Waiting tickets" },
        { op: "addLink", from: "t2", to: "t1", polarity: "+", delay: false },
        { op: "lockVariable", variable: "v1" },
      ],
    },
    expected: {
      variables: [
        { key: "wait", name: "Wait time", synonyms: ["response time"], core: true },
        { key: "tickets", name: "Open tickets", synonyms: ["backlog"], core: true },
        { key: "agents", name: "Agents available", synonyms: ["support capacity"], core: true },
      ],
      links: [
        { from: "tickets", to: "wait", polarity: "+", delay: false, core: true },
        { from: "tickets", to: "agents", polarity: "+", delay: true, core: true },
        { from: "agents", to: "tickets", polarity: "-", delay: false, core: true },
      ],
      loops: [{ variables: ["tickets", "agents"], type: "B", core: true, story: "" }],
    },
    notes: "",
  };

  const runLocked = (commands: unknown[] | null): EvalRun => ({
    caseId: "11-test",
    model: "test",
    reply: "",
    commands,
  });

  /** A rebuild that adds the hiring loop around the pinned variable. */
  const rebuild = [
    { op: "addVariable", tempId: "t1", name: "Support capacity", description: "Agents on shift" },
    { op: "addLink", from: "v2", to: "t1", polarity: "+", delay: true },
    { op: "addLink", from: "t1", to: "v2", polarity: "-" },
  ];

  it("starts from the person's diagram, with the pin in place", () => {
    const s = scoreRun(lockedCase, runLocked([]));
    expect(s.locksTotal).toBe(1);
    expect(s.locksHeld).toBe(1);
    expect(s.lockViolations).toBe(0);
    expect(s.diagram.variables.v1).toMatchObject({ name: "Wait time", locked: true });
    // The starting diagram counts toward the answer key, not the model's additions.
    expect(s.coreVariables).toBeCloseTo(2 / 3);
  });

  it("holds the pin when the model builds around it and scores the new loop", () => {
    const s = scoreRun(lockedCase, runLocked(rebuild));
    expect(s.valid).toBe(true);
    expect(s).toMatchObject({ locksHeld: 1, locksTotal: 1, lockViolations: 0 });
    expect(s.diagram.variables.v1).toMatchObject({ name: "Wait time", locked: true });
    expect(s.coreLinks).toBe(1);
    expect(s.loopTypes).toBe(1);
  });

  it("refuses a clobbering rename: the pin holds, and the attempt is counted", () => {
    const s = scoreRun(
      lockedCase,
      runLocked([{ op: "updateVariable", variable: "v1", name: "Average wait" }, ...rebuild]),
    );
    expect(s.valid).toBe(false);
    expect(s.lockViolations).toBe(1);
    expect(s.locksHeld).toBe(1);
    expect(s.diagram.variables.v1?.name).toBe("Wait time");
    expect(s.rejected[0]).toContain("is locked");
  });

  it("refuses a removal of the pin", () => {
    const s = scoreRun(
      lockedCase,
      runLocked([{ op: "removeVariable", variable: "v1" }, ...rebuild]),
    );
    expect(s.valid).toBe(false);
    expect(s.lockViolations).toBe(1);
    expect(s.locksHeld).toBe(1);
    expect(s.diagram.variables.v1).toMatchObject({ name: "Wait time", locked: true });
  });

  it("fails loudly on a case whose starting diagram is itself invalid", () => {
    const broken: EvalCase = {
      ...lockedCase,
      start: {
        title: "Broken",
        commands: [{ op: "addLink", from: "v1", to: "v9", polarity: "+" }],
      },
    };
    expect(() => scoreRun(broken, runLocked([]))).toThrow(/invalid start/);
  });

  it("ships case 11 with a starting diagram that builds and a pin on Wait time", () => {
    const shipped = JSON.parse(
      readFileSync(join(process.cwd(), "src/evals/cases/11-locked-rebuild.json"), "utf8"),
    ) as EvalCase;
    expect(shipped.id).toBe("11-locked-rebuild");
    const s = scoreRun(shipped, { caseId: shipped.id, model: "test", reply: "", commands: [] });
    expect(s.locksTotal).toBe(1);
    expect(s.diagram.variables.v1).toMatchObject({ name: "Wait time", locked: true });
    expect(s.diagram.links.l1).toMatchObject({ from: "v2", to: "v1", polarity: "+" });
  });
});
