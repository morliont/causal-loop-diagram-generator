import { applyBatch } from "@/commands/apply";
import type { Command } from "@/commands/schema";
import { createEmptyDiagram } from "@/model/diagram";
import type { Diagram } from "@/model/schema";
import { describe, expect, it } from "vitest";
import { placeBatch } from "./placeBatch";

const NOW = "2026-01-01T00:00:00.000Z";
const empty = () => createEmptyDiagram({ id: "d1", now: NOW });
const run = (d: Diagram, commands: Command[]) =>
  applyBatch(d, commands, { source: "ai", now: NOW });

const ring = (n: number): Command[] => [
  ...Array.from({ length: n }, (_, i) => ({
    op: "addVariable" as const,
    tempId: `t${i + 1}`,
    name: `Variable ${i + 1}`,
  })),
  ...Array.from({ length: n }, (_, i) => ({
    op: "addLink" as const,
    from: `t${i + 1}`,
    to: `t${((i + 1) % n) + 1}`,
    polarity: "+" as const,
  })),
];

describe("placeBatch", () => {
  it("tidies a first draft", () => {
    const placed = placeBatch(
      run(empty(), [
        { op: "addVariable", tempId: "t1", name: "Workload" },
        { op: "addVariable", tempId: "t2", name: "Stress" },
        { op: "addVariable", tempId: "t3", name: "Productivity" },
        { op: "addLink", from: "t1", to: "t2", polarity: "+" },
        { op: "addLink", from: "t2", to: "t3", polarity: "-" },
        { op: "addLink", from: "t3", to: "t1", polarity: "-" },
      ]),
    );
    const cells = Object.values(placed.variables).map((v) => `${v.position.col},${v.position.row}`);
    expect(cells).toHaveLength(3);
    expect(new Set(cells).size).toBe(3);
  });

  it("places only new variables", () => {
    const first = placeBatch(run(empty(), ring(3)));
    const result = run(first, [{ op: "addVariable", tempId: "t1", name: "Extra" }]);
    const placed = placeBatch(result);
    for (const [id, v] of Object.entries(first.variables))
      expect(placed.variables[id]?.position).toEqual(v.position);
    const added = result.summary.variables.added;
    expect(added).toHaveLength(1);
    const id = added[0]!;
    expect(placed.variables[id]?.position).toBeDefined();
  });

  it("60 variables place in under 2 s", () => {
    const result = run(empty(), ring(60));
    const start = performance.now();
    placeBatch(result);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
