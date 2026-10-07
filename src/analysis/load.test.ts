import { describe, expect, it } from "vitest";
import { makeDiagram } from "@/test/fixtures";
import { loadDiagram } from "./load";
import { findLoops } from "./loops";
import { labelLoops } from "./numbering";

describe("loadDiagram", () => {
  it("numbers loops that have no number yet", () => {
    const raw = makeDiagram(
      ["A", "B", "C"],
      [
        ["A", "B", "+"],
        ["B", "A", "+"],
        ["B", "C", "+"],
        ["C", "B", "-"],
      ],
    );
    const loaded = loadDiagram(structuredClone(raw));
    if (!loaded.ok) throw new Error(loaded.error);
    const labels = labelLoops(loaded.value, findLoops(loaded.value)).map((l) => l.label);
    expect(labels.sort()).toEqual(["B1", "R1"]);
  });

  it("keeps numbers that are already there", () => {
    const raw = makeDiagram(
      ["A", "B"],
      [
        ["A", "B", "+"],
        ["B", "A", "+"],
      ],
    );
    raw.loops["v1>v2"] = { numbers: { R: 7 } };
    raw.counters.nextR = 8;
    const loaded = loadDiagram(raw);
    expect(loaded.ok && loaded.value.loops["v1>v2"]).toEqual({ numbers: { R: 7 } });
  });

  it("passes on parse errors", () => {
    expect(loadDiagram({ schemaVersion: 1 }).ok).toBe(false);
  });
});
