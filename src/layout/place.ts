import { compareIds } from "@/model/ids";
import type { Diagram, Position } from "@/model/schema";
import { boxRect, boxSize, GRID, rectCenter, rectsOverlap, type Point, type Rect } from "./grid";
import { OVERLAP_MARGIN } from "./tidy";

/** Rings searched around the anchor, in cells; far enough for any realistic diagram. */
const MAX_RING = 80;
/** Rings past the first free one still considered, so a crossing-free spot can win. */
const RING_SLACK = 3;
/** One link crossing weighs as much as this many pixels of extra distance. */
const CROSSING_COST = 6 * GRID;

/**
 * Spec §7 placement of new variables in an existing diagram: each one, in id order,
 * goes on the nearest rings around the variables it links to (or to the right of the
 * diagram when it links to none). Candidates that break the overlap rule are skipped;
 * the rest are scored on distance plus link crossings, ties broken by row, then
 * column. Existing variables never move. Same input → same output.
 */
export function placeNew(d: Diagram, ids: readonly string[]): Diagram {
  const toPlace = new Set(ids.filter((id) => Object.hasOwn(d.variables, id)));
  if (toPlace.size === 0) return d;
  const rects = new Map<string, Rect>();
  for (const v of Object.values(d.variables))
    if (!toPlace.has(v.id)) rects.set(v.id, boxRect(v.position, boxSize(v.name)));

  const positions: Record<string, Position> = {};
  for (const id of [...toPlace].sort(compareIds)) {
    const variable = d.variables[id]!;
    const size = boxSize(variable.name);
    const neighbours = Object.values(d.links)
      .flatMap((l) => (l.from === id ? [l.to] : l.to === id ? [l.from] : []))
      .filter((n) => n !== id && rects.has(n));
    const anchor = anchorFor(neighbours, rects);
    const position = bestSpot(d, rects, anchor, size, neighbours);
    positions[id] = position;
    rects.set(id, boxRect(position, size));
  }
  const variables = { ...d.variables };
  for (const [id, position] of Object.entries(positions))
    variables[id] = { ...variables[id]!, position };
  return { ...d, variables };
}

/** The point to place around: the neighbours' centre, or right of everything placed. */
function anchorFor(neighbours: string[], rects: Map<string, Rect>): Point {
  const centres = neighbours.map((n) => rectCenter(rects.get(n)!));
  if (centres.length > 0)
    return {
      x: centres.reduce((s, c) => s + c.x, 0) / centres.length,
      y: centres.reduce((s, c) => s + c.y, 0) / centres.length,
    };
  if (rects.size === 0) return { x: 6 * GRID, y: 4 * GRID };
  const all = [...rects.values()];
  const right = Math.max(...all.map((r) => r.x + r.width));
  const top = Math.min(...all.map((r) => r.y));
  const bottom = Math.max(...all.map((r) => r.y + r.height));
  return { x: right + 6 * GRID, y: (top + bottom) / 2 };
}

function bestSpot(
  d: Diagram,
  rects: Map<string, Rect>,
  anchor: Point,
  size: { cols: number; rows: number },
  neighbours: string[],
): Position {
  const width = size.cols * GRID;
  const height = size.rows * GRID;
  const origin = {
    col: Math.round((anchor.x - width / 2) / GRID),
    row: Math.round((anchor.y - height / 2) / GRID),
  };
  const others = [...rects.values()];
  // Links between placed variables, as straight segments between box centres.
  const segments = Object.values(d.links).flatMap((l) => {
    const a = rects.get(l.from);
    const b = rects.get(l.to);
    return a && b && l.from !== l.to ? [[rectCenter(a), rectCenter(b)] as const] : [];
  });
  const targets = neighbours.map((n) => rectCenter(rects.get(n)!));

  let best: { position: Position; score: number } | null = null;
  let lastRing = MAX_RING;
  for (let ring = 0; ring <= lastRing; ring++) {
    for (const position of ringCells(origin, ring)) {
      const rect = boxRect(position, { cols: size.cols, rows: size.rows, lines: [] });
      if (others.some((r) => rectsOverlap(rect, r, OVERLAP_MARGIN))) continue;
      const centre = rectCenter(rect);
      const crossings = targets.reduce(
        (sum, t) => sum + segments.filter(([p, q]) => crosses(centre, t, p, q)).length,
        0,
      );
      const score =
        Math.hypot(centre.x - anchor.x, centre.y - anchor.y) + crossings * CROSSING_COST;
      if (!best || score < best.score || (score === best.score && before(position, best.position)))
        best = { position, score };
    }
    if (best && lastRing === MAX_RING) lastRing = Math.min(MAX_RING, ring + RING_SLACK);
  }
  // Unreachable for realistic diagrams; the origin keeps the function total.
  return best?.position ?? origin;
}

const before = (a: Position, b: Position) => a.row < b.row || (a.row === b.row && a.col < b.col);

/** The cells at exactly `ring` steps (Chebyshev distance) from `origin`. */
function ringCells(origin: Position, ring: number): Position[] {
  if (ring === 0) return [origin];
  const cells: Position[] = [];
  for (let dc = -ring; dc <= ring; dc++)
    for (let dr = -ring; dr <= ring; dr++)
      if (Math.max(Math.abs(dc), Math.abs(dr)) === ring)
        cells.push({ col: origin.col + dc, row: origin.row + dr });
  return cells;
}

/** True if segments ab and pq cross at a point that is not a shared end. */
export function crosses(a: Point, b: Point, p: Point, q: Point): boolean {
  const same = (u: Point, v: Point) => u.x === v.x && u.y === v.y;
  if (same(a, p) || same(a, q) || same(b, p) || same(b, q)) return false;
  const side = (u: Point, v: Point, w: Point) =>
    Math.sign((v.x - u.x) * (w.y - u.y) - (v.y - u.y) * (w.x - u.x));
  return side(a, b, p) * side(a, b, q) < 0 && side(p, q, a) * side(p, q, b) < 0;
}
