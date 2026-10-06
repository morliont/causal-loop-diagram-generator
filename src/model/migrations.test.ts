import { describe, expect, it } from "vitest";
import { makeDiagram } from "@/test/fixtures";
import { CURRENT_SCHEMA_VERSION, parseDiagram } from "./migrations";

describe("parseDiagram", () => {
  it("accepts a current-version diagram", () => {
    const d = makeDiagram(["A", "B"], [["A", "B", "+"]]);
    const result = parseDiagram(JSON.parse(JSON.stringify(d)));
    expect(result).toEqual({ ok: true, value: d });
  });

  it("rejects non-objects", () => {
    expect(parseDiagram("hello")).toEqual({ ok: false, error: "not a diagram object" });
    expect(parseDiagram(null).ok).toBe(false);
  });

  it("rejects a missing or invalid schemaVersion", () => {
    const d: Record<string, unknown> = { ...makeDiagram([], []) };
    delete d.schemaVersion;
    expect(parseDiagram(d)).toEqual({ ok: false, error: "missing or invalid schemaVersion" });
  });

  it("rejects diagrams from a newer version", () => {
    const d = { ...makeDiagram([], []), schemaVersion: CURRENT_SCHEMA_VERSION + 1 };
    const result = parseDiagram(d);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("newer version");
  });

  it("reports validation problems with their path", () => {
    const d = makeDiagram(["A"], []);
    d.variables.v1!.name = "";
    const result = parseDiagram(d);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("variables.v1.name");
  });
});
