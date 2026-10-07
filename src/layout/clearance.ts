import type { Link } from "@/model/schema";
import { arcGeometry, DEFAULT_BEND, signPosition, type ArcGeometry } from "./arc";
import type { Point, Rect } from "./grid";

/** An arc may pass this close to a box it does not connect, in pixels. */
const BOX_PAD = 6;
/** A sign keeps at least this distance from other arcs and signs, in pixels. */
const SIGN_ROOM = 14;

const inBox = (p: Point, r: Rect, pad: number) =>
  p.x > r.x - pad && p.x < r.x + r.width + pad && p.y > r.y - pad && p.y < r.y + r.height + pad;

/** True if the arc runs through a box other than the two it connects. */
function hitsBox(g: ArcGeometry, link: Link, rects: ReadonlyMap<string, Rect>): boolean {
  for (const [id, r] of rects) {
    if (id === link.from || id === link.to) continue;
    if (g.samples.some((p) => inBox(p, r, BOX_PAD))) return true;
  }
  return false;
}

/**
 * Bends that keep arcs out of other boxes (spec §7). Starting from each link's preferred
 * bend (the loop-aware default), it tries a stronger and a weaker curve on the same side,
 * then the other side, and keeps the first arc that passes no box. A link and its reverse
 * are decided together and only on the same side, so they still curve apart. Bends the
 * user set are never changed. Links that cannot be cleared keep their preferred bend.
 */
export function clearBends(
  links: readonly Link[],
  preferred: ReadonlyMap<string, number>,
  rects: ReadonlyMap<string, Rect>,
): Map<string, number> {
  const result = new Map<string, number>();
  const pairs = new Map<string, Link[]>();
  for (const l of links) {
    if (l.bend !== undefined) continue;
    const key = [l.from, l.to].sort().join("|");
    pairs.set(key, [...(pairs.get(key) ?? []), l]);
  }
  for (const group of pairs.values()) {
    const base = preferred.get(group[0]!.id) ?? DEFAULT_BEND;
    const twoWay = group.length > 1;
    const options = [base, base * 1.75, base * 0.5];
    if (!twoWay) options.push(-base, -base * 1.75, -base * 0.5);
    const clear = options.find((bend) =>
      group.every((l) => {
        const g = arcGeometry(rects.get(l.from)!, rects.get(l.to)!, bend);
        return !g || !hitsBox(g, l, rects);
      }),
    );
    for (const l of group) result.set(l.id, clear ?? preferred.get(l.id) ?? DEFAULT_BEND);
  }
  return result;
}

/**
 * Sign positions that do not sit on another arc or sign (spec §7: which arc a sign
 * belongs to must be clear). Each sign tries spots along its own arc near the arrowhead,
 * outside the curve first, and takes the first one at least SIGN_ROOM from every other
 * arc, every sign placed before it and every box; otherwise it keeps the default spot.
 */
export function placeSigns(
  arcs: readonly { id: string; geometry: ArcGeometry | null }[],
  rects: Iterable<Rect>,
): Map<string, Point> {
  const boxes = [...rects];
  const placed = new Map<string, Point>();
  const candidates: [number, 1 | -1][] = [
    [0.8, 1],
    [0.7, 1],
    [0.88, 1],
    [0.6, 1],
    [0.8, -1],
    [0.7, -1],
  ];
  for (const { id, geometry } of arcs) {
    if (!geometry) continue;
    const others = arcs.filter((a) => a.id !== id && a.geometry).map((a) => a.geometry!.samples);
    const free = (p: Point) =>
      others.every((samples) =>
        samples.every((q) => Math.hypot(p.x - q.x, p.y - q.y) >= SIGN_ROOM),
      ) &&
      [...placed.values()].every((q) => Math.hypot(p.x - q.x, p.y - q.y) >= SIGN_ROOM) &&
      boxes.every((r) => !inBox(p, r, 4));
    const spot = candidates.map(([f, side]) => signPosition(geometry, f, side)).find(free);
    placed.set(id, spot ?? geometry.signAt);
  }
  return placed;
}
