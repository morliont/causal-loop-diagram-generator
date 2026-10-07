import { describe, expect, it } from "vitest";
import type { Link } from "@/model/schema";
import { arcGeometry, DEFAULT_BEND } from "./arc";
import { loopBends } from "./bends";
import { rectCenter, type Rect } from "./grid";

const box = (x: number, y: number): Rect => ({ x, y, width: 96, height: 48 });
const link = (id: string, from: string, to: string): Link => ({
  id,
  from,
  to,
  polarity: "+",
  delay: false,
});
const rects = new Map([
  ["a", box(0, 0)],
  ["b", box(400, 0)],
  ["c", box(200, 300)],
]);
const centre = { x: 248, y: 124 };
const distance = (p: { x: number; y: number }) => Math.hypot(p.x - centre.x, p.y - centre.y);

/** True if the arc's midpoint lies farther from the loop centre than its chord's midpoint. */
function bulgesOutward(l: Link, bend: number) {
  const g = arcGeometry(rects.get(l.from)!, rects.get(l.to)!, bend)!;
  const p = rectCenter(rects.get(l.from)!);
  const q = rectCenter(rects.get(l.to)!);
  return distance(g.mid) > distance({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
}

describe("loopBends", () => {
  it("curves every link of a loop outward, whichever way the loop runs", () => {
    for (const order of [
      ["a", "b", "c"],
      ["a", "c", "b"],
    ]) {
      const links = order.map((v, i) => link(`l${i + 1}`, v, order[(i + 1) % 3]!));
      const loop = { key: order.join(">"), variables: order, links: links.map((l) => l.id) };
      const bends = loopBends(links, [loop], rects);
      for (const l of links) {
        expect(Math.abs(bends.get(l.id)!)).toBe(DEFAULT_BEND);
        expect(bulgesOutward(l, bends.get(l.id)!)).toBe(true);
      }
      // With the plain default, one of the two directions bulges inward.
    }
    const inward = ["a", "c", "b"].map((v, i, o) => link(`l${i + 1}`, v, o[(i + 1) % 3]!));
    expect(inward.every((l) => bulgesOutward(l, DEFAULT_BEND))).toBe(false);
  });

  it("gives a link and its reverse the same bend, so they curve apart", () => {
    const links = [
      link("l1", "a", "b"),
      link("l2", "b", "c"),
      link("l3", "c", "a"),
      link("l4", "b", "a"),
    ];
    const loop = { key: "a>b>c", variables: ["a", "b", "c"], links: ["l1", "l2", "l3"] };
    const bends = loopBends(links, [loop], rects);
    expect(bends.get("l4")).toBe(bends.get("l1"));
    const forward = arcGeometry(rects.get("a")!, rects.get("b")!, bends.get("l1"))!;
    const back = arcGeometry(rects.get("b")!, rects.get("a")!, bends.get("l4"))!;
    expect(Math.sign(forward.mid.y - 24)).toBe(-Math.sign(back.mid.y - 24));
  });

  it("leaves links that are on no loop of three or more to the plain default", () => {
    const links = [link("l1", "a", "b"), link("l2", "b", "a")];
    const twoWay = { key: "a>b", variables: ["a", "b"], links: ["l1", "l2"] };
    expect(loopBends(links, [twoWay], rects).size).toBe(0);
  });
});
