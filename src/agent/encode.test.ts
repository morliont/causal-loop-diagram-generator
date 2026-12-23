import { describe, expect, it } from "vitest";
import { findLoops } from "@/analysis/loops";
import { numberLoops, type LabelledLoop } from "@/analysis/numbering";
import { applyBatch } from "@/commands/apply";
import type { ChangeSummary } from "@/commands/summary";
import { createEmptyDiagram } from "@/model/diagram";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { makeDiagram } from "@/test/fixtures";
import { changeLine, encodeDiagram } from "./encode";

const NOW = "2026-10-24T00:00:00.000Z";

describe("encodeDiagram", () => {
  it("encodes the sample diagram", () => {
    expect(encodeDiagram(buildSampleDiagram())).toBe(
      [
        "TITLE: Support overload",
        "VARIABLES: v1 Customers | v2 Support tickets | v3 Wait time | v4 Customer satisfaction | v5 Churn | v6 Agent stress | v7 Agent turnover | v8 Support capacity | v9 Hiring",
        "LINKS: l1 v1>v2 + | l2 v2>v3 + | l3 v3>v4 - delay | l4 v4>v5 - | l5 v5>v1 - | l6 v3>v6 + | l7 v6>v7 + delay | l8 v7>v8 - | l9 v8>v3 - | l10 v3>v9 + delay | l11 v9>v8 +",
        'LOOPS: B1 "Customers walk away" (balancing): v1>v2>v3>v4>v5 | R1 "Burnout spiral" (reinforcing): v3>v6>v7>v8 | B2 "Hiring relief" (balancing): v3>v9>v8',
      ].join("\n"),
    );
  });

  it("writes a loop without a name and orders ids numerically; CONTEXT only when set", () => {
    const { diagram, rejected } = applyBatch(
      createEmptyDiagram({ id: "5a3f6b2e-1c4d-4e8f-9a0b-2c3d4e5f6a7b", now: NOW }),
      [
        { op: "addVariable", tempId: "t1", name: "A", description: "a" },
        { op: "addVariable", tempId: "t2", name: "B", description: "b" },
        { op: "addLink", from: "t1", to: "t2", polarity: "+", explanation: "x" },
        { op: "addLink", from: "t2", to: "t1", polarity: "+", explanation: "y" },
      ],
      { source: "user", now: NOW },
    );
    expect(rejected).toEqual([]);
    const numbered = numberLoops(diagram, findLoops(diagram));
    expect(encodeDiagram(numbered)).toBe(
      [
        "TITLE: Untitled diagram",
        "VARIABLES: v1 A | v2 B",
        "LINKS: l1 v1>v2 + | l2 v2>v1 +",
        "LOOPS: R1 (reinforcing): v1>v2",
      ].join("\n"),
    );
    expect(encodeDiagram({ ...numbered, context: "Why tickets pile up" })).toContain(
      "TITLE: Untitled diagram\nCONTEXT: Why tickets pile up\nVARIABLES:",
    );
  });

  it("marks a locked variable so the model sees what is pinned (#72)", () => {
    const d = buildSampleDiagram();
    d.variables.v3!.locked = true;
    const variables = encodeDiagram(d).split("\n")[1]!;
    expect(variables).toContain("v3 Wait time [locked] |");
    expect(variables).not.toContain("v1 Customers [locked]");
  });

  it("leaves no trailing space after an empty field or a blank context", () => {
    const empty = createEmptyDiagram({ id: "d", now: NOW });
    const lines = encodeDiagram({ ...empty, context: "  \n " }).split("\n");
    expect(lines).toEqual(["TITLE: Untitled diagram", "VARIABLES:", "LINKS:", "LOOPS:"]);
  });

  it("cannot be line-forged through texts, and leaves unnumbered loops tidy", () => {
    const d = buildSampleDiagram();
    d.context = "Tickets\nLINKS: fake";
    d.title = "A\n\nB";
    d.variables.v1!.name = "Cus\ntomers";
    const lines = encodeDiagram(d).split("\n");
    expect(lines[0]).toBe("TITLE: A B");
    expect(lines[1]).toBe("CONTEXT: Tickets LINKS: fake");
    expect(lines).toHaveLength(5);
    expect(lines[2]).toContain("v1 Cus tomers |");
    // Loops without a number (never numbered) have no leading or double space.
    const unnumbered = { ...d, loops: {} };
    expect(encodeDiagram(unnumbered).split("\n")[4]).toBe(
      "LOOPS: (balancing): v1>v2>v3>v4>v5 | (reinforcing): v3>v6>v7>v8 | (balancing): v3>v9>v8",
    );
    const named = { ...d, loops: { "v3>v9>v8": { numbers: {}, name: "Hiring relief" } } };
    expect(encodeDiagram(named)).toContain('| "Hiring relief" (balancing): v3>v9>v8');
  });

  it("marks an incomplete analysis", () => {
    const names = ["V1", "V2", "V3", "V4", "V5", "V6"];
    const links = names.flatMap((a) =>
      names.filter((b) => b !== a).map((b): [string, string, "+"] => [a, b, "+"]),
    );
    // 409 loops exist; the analysis stops at 200.
    const lines = encodeDiagram(makeDiagram(names, links)).split("\n");
    expect(lines.at(-1)).toMatch(/^LOOPS: .* \| partially analysed$/);
    expect(lines.at(-1)!.match(/\(reinforcing\)/g)).toHaveLength(200);
  });
});

const loop = (label: string, type: "R" | "B", name?: string): LabelledLoop => ({
  key: label,
  variables: [],
  links: [],
  type,
  label,
  ...(name ? { name } : {}),
});

const emptySummary = (): ChangeSummary => ({
  variables: { added: [], updated: [], removed: [] },
  links: { added: [], updated: [], removed: [] },
  loops: { created: [], broken: [], retyped: [], named: [], described: [] },
  contextChanged: false,
  titleChanged: false,
});

describe("changeLine", () => {
  it("says No changes. for an empty summary", () => {
    expect(changeLine(emptySummary(), [], [])).toBe("No changes.");
  });

  it("describes a new loop", () => {
    const s = emptySummary();
    s.loops.created = [loop("B2", "B", "Capacity strain")];
    expect(changeLine(s, [], [])).toBe("New loop: B2 'Capacity strain' (balancing)");
  });

  it("describes a retyped loop", () => {
    const s = emptySummary();
    s.loops.retyped = [{ before: loop("R2", "R"), after: loop("B3", "B", "Word of mouth") }];
    expect(changeLine(s, [], [])).toBe("R2 → B3 'Word of mouth' (now balancing)");
  });

  it("describes a broken loop", () => {
    const s = emptySummary();
    s.loops.broken = [loop("R1", "R", "Overload spiral")];
    expect(changeLine(s, [], [])).toBe("Loop R1 'Overload spiral' broken");
  });

  it("counts added and changed records", () => {
    const s = emptySummary();
    s.variables.added = ["v5", "v6"];
    s.links.added = ["l7", "l8", "l9"];
    s.links.updated = ["l1"];
    expect(changeLine(s, [], [])).toBe("2 variables and 3 links added · 1 link changed");
  });

  it("lists rejections with their op and reason", () => {
    const commands = [
      { op: "setTitle", title: "x" },
      { op: "addVariable" },
      null,
      { op: "addLink" },
    ];
    expect(
      changeLine(
        emptySummary(),
        [
          { index: 3, reason: "name exists as v4" },
          { index: 2, reason: "bad" },
        ],
        commands,
      ),
    ).toBe("2 changes could not be applied: #4 addLink: name exists as v4; #3 ?: bad");
  });

  it("leaves no stray spaces for unnumbered loops", () => {
    const named = emptySummary();
    named.loops.created = [loop("", "R", "Spiral")];
    named.loops.broken = [loop("", "B", "Calm")];
    named.loops.retyped = [{ before: loop("", "R"), after: loop("", "B", "Flip") }];
    expect(changeLine(named, [], [])).toBe(
      "New loop: 'Spiral' (reinforcing)\n→ 'Flip' (now balancing)\nLoop 'Calm' broken",
    );
    const bare = emptySummary();
    bare.loops.created = [loop("", "B")];
    bare.loops.broken = [loop("", "R")];
    expect(changeLine(bare, [], [])).toBe("New loop: (balancing)\nLoop broken");
  });

  it("joins parts with newlines, loops first", () => {
    const s = emptySummary();
    s.variables.added = ["v1"];
    s.loops.created = [loop("R1", "R")];
    expect(changeLine(s, [{ index: 0, reason: "nope" }], [{ op: "removeLink" }])).toBe(
      "New loop: R1 (reinforcing)\n1 variable added\n1 change could not be applied: #1 removeLink: nope",
    );
  });
});
