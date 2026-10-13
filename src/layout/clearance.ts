import type { Link } from "@/model/schema";
import { arcGeometry, DEFAULT_BEND, signPosition, type ArcGeometry } from "./arc";
import type { Point, Rect } from "./grid";

/** An arc may pass this close to a box it does not connect, in pixels. */
const BOX_PAD = 6;
/** A sign keeps at least this distance from other arcs and signs, in pixels. */
const SIGN_ROOM = 14;
/** …and this distance from the centre of a delay mark (its ticks reach about 10 px). */
const DELAY_ROOM = 22;

const inBox = (p: Point, r: Rect, pad: number) =>
  p.x > r.x - pad && p.x < r.x + r.width + pad && p.y > r.y - pad && p.y < r.y + r.height + pad;

/** How many boxes the arc runs through, other than the two it connects. */
function boxesHit(g: ArcGeometry | null, link: Link, rects: ReadonlyMap<string, Rect>): number {
  if (!g) return 0;
  let hits = 0;
  for (const [id, r] of rects) {
    if (id === link.from || id === link.to) continue;
    if (g.samples.some((p) => inBox(p, r, BOX_PAD))) hits += 1;
  }
  return hits;
}

/**
 * Bends that keep arcs out of other boxes (spec §7). Starting from each link's preferred
 * bend (the loop-aware default), it tries a stronger and a weaker curve on the same side,
 * then the other side, and keeps the first arc that passes no box (or else the one that
 * passes the fewest). A link and its reverse are decided together and only on the same
 * side, so they still curve apart. Bends the user set are never changed.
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
    const factors = [1, 1.75, 0.5, 2.5, 3.5];
    const options = factors.map((f) => base * f);
    if (!twoWay) options.push(...factors.map((f) => -base * f));
    // The first option that passes no box; failing that, the one passing the fewest.
    let best = { bend: base, hits: Infinity };
    for (const bend of options) {
      const hits = group.reduce(
        (sum, l) =>
          sum + boxesHit(arcGeometry(rects.get(l.from)!, rects.get(l.to)!, bend), l, rects),
        0,
      );
      if (hits < best.hits) best = { bend, hits };
      if (hits === 0) break;
    }
    for (const l of group) result.set(l.id, best.bend);
  }
  return result;
}

/**
 * Sign positions that do not sit on another arc, sign or delay mark (spec §7: which arc
 * a sign belongs to must be clear). Each sign tries spots along its own arc near the
 * arrowhead, outside the curve first, and takes the first one at least SIGN_ROOM from
 * every other arc, every sign placed before it and every box, and DELAY_ROOM from every
 * delay mark (its own included); otherwise it keeps the default spot, or the spot
 * farthest from the delay marks.
 */
export function placeSigns(
  arcs: readonly { id: string; geometry: ArcGeometry | null; delay?: boolean }[],
  rects: Iterable<Rect>,
): Map<string, Point> {
  const boxes = [...rects];
  const delays = arcs.flatMap((a) => (a.delay && a.geometry ? [a.geometry.mid] : []));
  const placed = new Map<string, Point>();
  const candidates: [number, 1 | -1][] = [
    [0.8, 1],
    [0.7, 1],
    [0.88, 1],
    [0.6, 1],
    [0.8, -1],
    [0.7, -1],
    [0.9, 1],
    [0.9, -1],
  ];
  for (const { id, geometry } of arcs) {
    if (!geometry) continue;
    const others = arcs.filter((a) => a.id !== id && a.geometry).map((a) => a.geometry!.samples);
    const free = (p: Point) =>
      others.every((samples) =>
        samples.every((q) => Math.hypot(p.x - q.x, p.y - q.y) >= SIGN_ROOM),
      ) &&
      [...placed.values()].every((q) => Math.hypot(p.x - q.x, p.y - q.y) >= SIGN_ROOM) &&
      delays.every((q) => Math.hypot(p.x - q.x, p.y - q.y) >= DELAY_ROOM) &&
      boxes.every((r) => !inBox(p, r, 4));
    const spots = candidates.map(([f, side]) => signPosition(geometry, f, side));
    // No free spot (a short arc): at least keep the sign off the delay marks.
    const fromDelays = (p: Point) =>
      Math.min(...delays.map((q) => Math.hypot(p.x - q.x, p.y - q.y)));
    const fallback =
      delays.length > 0
        ? spots.reduce((best, p) => (fromDelays(p) > fromDelays(best) ? p : best), geometry.signAt)
        : geometry.signAt;
    placed.set(id, spots.find(free) ?? fallback);
  }
  return placed;
}
