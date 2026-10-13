import { describe, expect, it } from "vitest";
import { buildView } from "@/canvas/view";
import type { Link } from "@/model/schema";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { arcGeometry, DEFAULT_BEND, delayTicks } from "./arc";
import { clearBends, placeSigns } from "./clearance";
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

describe("placeSigns", () => {
  const dist = (p: { x: number; y: number }, q: { x: number; y: number }) =>
    Math.hypot(p.x - q.x, p.y - q.y);
  /** The distance from a point to the nearest end or middle of a delay mark's ticks. */
  const toTicks = (p: { x: number; y: number }, g: NonNullable<ReturnType<typeof arcGeometry>>) =>
    Math.min(
      ...delayTicks(g).flatMap((t) => [
        dist(p, { x: t.x1, y: t.y1 }),
        dist(p, { x: t.x2, y: t.y2 }),
        dist(p, { x: (t.x1 + t.x2) / 2, y: (t.y1 + t.y2) / 2 }),
      ]),
    );

  it("keeps a short link's sign off its own delay mark", () => {
    const a = box(0, 0);
    const b = box(150, 0);
    const g = arcGeometry(a, b)!;
    // Without the delay the sign takes its usual spot, which is on the mark.
    expect(toTicks(placeSigns([{ id: "l1", geometry: g }], [a, b]).get("l1")!, g)).toBeLessThan(12);
    const sign = placeSigns([{ id: "l1", geometry: g, delay: true }], [a, b]).get("l1")!;
    expect(toTicks(sign, g)).toBeGreaterThanOrEqual(12);
  });

  it("keeps a sign off another link's delay mark", () => {
    const a = box(0, 0);
    const b = box(300, 0);
    const c = box(150, -40);
    const g1 = arcGeometry(a, b, 0)!;
    const g2 = arcGeometry(c, box(150, 160), 0)!;
    const signs = placeSigns(
      [
        { id: "l1", geometry: g1, delay: true },
        { id: "l2", geometry: g2 },
      ],
      [a, b],
    );
    for (const s of signs.values()) expect(toTicks(s, g1)).toBeGreaterThanOrEqual(12);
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

  it("keeps every sign clear of every delay mark", () => {
    for (const l of view.links.filter((l) => l.delay))
      for (const { g } of arcs)
        expect(
          Math.hypot(l.geometry!.mid.x - g.signAt.x, l.geometry!.mid.y - g.signAt.y),
        ).toBeGreaterThanOrEqual(22);
  });

  it("puts no loop marker on a box", () => {
    for (const m of view.markers)
      for (const v of view.variables) expect(inBox(m.at, v.rect)).toBe(false);
  });
});
