import { describe, expect, it } from "vitest";
import { buildView } from "@/canvas/view";
import type { Link } from "@/model/schema";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { arcGeometry, DEFAULT_BEND } from "./arc";
import { clearBends } from "./clearance";
import type { Rect } from "./grid";

const box = (x: number, y: number): Rect => ({ x, y, width: 96, height: 48 });
const link = (id: string, from: string, to: string, bend?: number): Link => ({
  id,
  from,
  to,
  polarity: "+",
  delay: false,
  ...(bend === undefined ? {} : { bend }),
});
const inBox = (p: { x: number; y: number }, r: Rect) =>
  p.x > r.x && p.x < r.x + r.width && p.y > r.y && p.y < r.y + r.height;

describe("clearBends", () => {
  // B sits above the line from A to C, right where the default (left, here upward) arc peaks.
  const rects = new Map([
    ["a", box(0, 200)],
    ["b", box(300, 80)],
    ["c", box(600, 200)],
  ]);

  it("curves an arc around a box it would otherwise run through", () => {
    const l = link("l1", "a", "c");
    const before = arcGeometry(rects.get("a")!, rects.get("c")!, DEFAULT_BEND)!;
    expect(before.samples.some((p) => inBox(p, rects.get("b")!))).toBe(true);
    const bend = clearBends([l], new Map([["l1", DEFAULT_BEND]]), rects).get("l1")!;
    const after = arcGeometry(rects.get("a")!, rects.get("c")!, bend)!;
    expect(after.samples.some((p) => inBox(p, rects.get("b")!))).toBe(false);
  });

  it("never changes a bend the user set", () => {
    expect(clearBends([link("l1", "a", "c", 0.2)], new Map(), rects).has("l1")).toBe(false);
  });

  it("keeps a two-way pair on the same bend, so they still curve apart", () => {
    const bends = clearBends(
      [link("l1", "a", "c"), link("l2", "c", "a")],
      new Map([
        ["l1", DEFAULT_BEND],
        ["l2", DEFAULT_BEND],
      ]),
      rects,
    );
    expect(Math.sign(bends.get("l1")!)).toBe(Math.sign(bends.get("l2")!));
  });
});

describe("the sample diagram's view", () => {
  const view = buildView(buildSampleDiagram());
  const arcs = view.links.flatMap((l) => (l.geometry ? [{ id: l.id, g: l.geometry }] : []));

  it("runs no arc through a box it does not connect", () => {
    for (const l of view.links) {
      const others = view.variables.filter((v) => v.id !== l.from && v.id !== l.to);
      for (const v of others) expect(l.geometry!.samples.some((p) => inBox(p, v.rect))).toBe(false);
    }
  });

  it("keeps every sign clear of the other arcs", () => {
    for (const { id, g } of arcs)
      for (const other of arcs.filter((a) => a.id !== id))
        for (const p of other.g.samples)
          expect(Math.hypot(p.x - g.signAt.x, p.y - g.signAt.y)).toBeGreaterThanOrEqual(14);
  });

  it("puts no loop marker on a box", () => {
    for (const m of view.markers)
      for (const v of view.variables) expect(inBox(m.at, v.rect)).toBe(false);
  });
});
