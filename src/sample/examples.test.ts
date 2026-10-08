import { describe, expect, it } from "vitest";
import { exampleCopy, listExamples } from "./examples";

describe("examples", () => {
  it("lists all ten, each with a title", async () => {
    const list = await listExamples();
    expect(list).toHaveLength(10);
    expect(list[0]).toEqual({ key: "01-thermostat", title: expect.any(String) });
    for (const e of list) expect(e.title.length).toBeGreaterThan(0);
  });

  it("opens each as a copy with its own id, laid out and with named loops", async () => {
    const now = "2026-10-08T10:00:00.000Z";
    for (const { key } of await listExamples()) {
      const a = (await exampleCopy(key, now))!;
      const b = (await exampleCopy(key, now))!;
      expect(a.id).not.toBe(b.id);
      expect(a.createdAt).toBe(now);
      const vars = Object.values(a.variables);
      expect(vars.length).toBeGreaterThan(2);
      for (const v of vars) expect(v.position).toBeDefined();
      expect(Object.keys(a.loops).length).toBeGreaterThan(0);
    }
  });

  it("gives nothing for an unknown example", async () => {
    expect(await exampleCopy("nope", "2026-10-08T10:00:00.000Z")).toBeNull();
  });
});
