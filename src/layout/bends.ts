import type { Link } from "@/model/schema";
import { DEFAULT_BEND } from "./arc";
import { rectCenter, type Point, type Rect } from "./grid";

interface LoopShape {
  key: string;
  variables: string[];
  links: string[];
}

/**
 * Default bends that make loops read as loops (spec §7): a link on a loop of three or
 * more variables curves away from that loop's centre, so the loop draws as a rounded
 * shape whichever way it runs on screen. When a link is on several loops, the smallest
 * decides (ties by key). A link and its reverse (A→B, B→A) get the same bend, which
 * curves them to opposite sides, so they stay apart. Other links are not in the map and
 * keep DEFAULT_BEND. A bend the user set always wins; this is only the default.
 */
export function loopBends(
  links: readonly Link[],
  loops: readonly LoopShape[],
  rects: ReadonlyMap<string, Rect>,
): Map<string, number> {
  const smallest = new Map<string, LoopShape>();
  for (const loop of [...loops]
    .filter((l) => l.variables.length >= 3)
    .sort((a, b) => a.variables.length - b.variables.length || a.key.localeCompare(b.key)))
    for (const id of loop.links) if (!smallest.has(id)) smallest.set(id, loop);

  // One decision per pair of variables, made by the link on the smallest loop.
  const pairKey = (l: Link) => [l.from, l.to].sort().join("|");
  const deciding = new Map<string, { link: Link; loop: LoopShape }>();
  for (const link of links) {
    const loop = smallest.get(link.id);
    if (!loop) continue;
    const key = pairKey(link);
    const current = deciding.get(key);
    if (!current || loop.variables.length < current.loop.variables.length)
      deciding.set(key, { link, loop });
  }

  const bends = new Map<string, number>();
  for (const link of links) {
    const decision = deciding.get(pairKey(link));
    if (!decision) continue;
    const { link: decider, loop } = decision;
    const centres = loop.variables.flatMap((v) => {
      const r = rects.get(v);
      return r ? [rectCenter(r)] : [];
    });
    const a = rects.get(decider.from);
    const b = rects.get(decider.to);
    if (!a || !b || centres.length === 0) continue;
    bends.set(link.id, outward(rectCenter(a), rectCenter(b), centroid(centres)) * DEFAULT_BEND);
  }
  return bends;
}

const centroid = (points: Point[]): Point => ({
  x: points.reduce((s, p) => s + p.x, 0) / points.length,
  y: points.reduce((s, p) => s + p.y, 0) / points.length,
});

/**
 * +1 when the left of a→b (where a positive bend bulges, see arcGeometry) faces away from
 * `centre`, else −1. A centre on the line counts as +1, the plain default.
 */
function outward(a: Point, b: Point, centre: Point): 1 | -1 {
  const left = { x: b.y - a.y, y: -(b.x - a.x) };
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  return left.x * (mid.x - centre.x) + left.y * (mid.y - centre.y) >= 0 ? 1 : -1;
}
