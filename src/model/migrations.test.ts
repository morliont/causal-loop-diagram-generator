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

  describe("with hostile input", () => {
    const protoKeys = () => Object.getOwnPropertyNames(Object.prototype).sort();
    const json = () => JSON.parse(JSON.stringify(makeDiagram(["A", "B"], [["A", "B", "+"]])));

    it("reports malformed ids instead of throwing", () => {
      const d = json();
      d.variables.vx = { id: "vx", name: "X", position: { col: 0, row: 0 } };
      d.links.lx = { id: "lx", from: "vx", to: "v1", polarity: "+", delay: false };
      let result: ReturnType<typeof parseDiagram> | undefined;
      expect(() => (result = parseDiagram(d))).not.toThrow();
      expect(result?.ok).toBe(false);
      if (result && !result.ok) {
        expect(result.error).toContain('invalid variable id "vx"');
        expect(result.error).toContain('invalid link id "lx"');
      }
    });

    it.each(["__proto__", "constructor", "toString"])(
      "rejects %s as a record key without throwing or polluting",
      (key) => {
        const before = protoKeys();
        for (const record of ["variables", "links", "loops"] as const) {
          const d = json();
          // An own "__proto__" key, as JSON.parse creates it (plain assignment would not).
          Object.defineProperty(d[record], key, {
            value: { id: key, name: "P", numbers: { R: 1 }, polarity: "-" },
            enumerable: true,
            writable: true,
            configurable: true,
          });
          let result: ReturnType<typeof parseDiagram> | undefined;
          expect(() => (result = parseDiagram(d))).not.toThrow();
          expect(result?.ok).toBe(false);
        }
        expect(protoKeys()).toEqual(before);
      },
    );
  });
});
