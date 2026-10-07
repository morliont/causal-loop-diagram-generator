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
