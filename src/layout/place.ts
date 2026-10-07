import { compareIds } from "@/model/ids";
import type { Diagram, Position } from "@/model/schema";
import { boxRect, boxSize, GRID, rectCenter, rectsOverlap, type Point, type Rect } from "./grid";
import { OVERLAP_MARGIN } from "./tidy";

/** Rings searched around the anchor, in cells; beyond it, the box goes right of everything. */
const MAX_RING = 80;
/** One link crossing weighs as much as this many pixels of extra distance. */
const CROSSING_COST = 6 * GRID;

/**
 * Spec §7 placement of new variables in an existing diagram. They are placed one at a
 * time: next is the one with the most already-placed neighbours (ties by id), so a
 * chain of new variables grows out from the existing diagram. Each goes on the nearest
 * rings around its placed neighbours (or right of the diagram when it has none);
 * candidates that break the overlap rule are skipped, the rest are scored on distance
 * plus link crossings, ties broken by row, then column. Existing variables never move.
 * Same input → same output.
 */
export function placeNew(d: Diagram, ids: readonly string[]): Diagram {
  const waiting = new Set(ids.filter((id) => Object.hasOwn(d.variables, id)));
  if (waiting.size === 0) return d;
  const rects = new Map<string, Rect>();
  for (const v of Object.values(d.variables))
    if (!waiting.has(v.id)) rects.set(v.id, boxRect(v.position, boxSize(v.name)));
  const neighboursOf = (id: string) => [
    ...new Set(
      Object.values(d.links)
        .flatMap((l) => (l.from === id ? [l.to] : l.to === id ? [l.from] : []))
        .filter((n) => n !== id && rects.has(n)),
    ),
  ];

  const positions: Record<string, Position> = {};
  while (waiting.size > 0) {
    const [id, neighbours] = [...waiting]
      .sort(compareIds)
      .map((w) => [w, neighboursOf(w)] as const)
      .reduce((best, next) => (next[1].length > best[1].length ? next : best));
    waiting.delete(id);
    const size = boxSize(d.variables[id]!.name);
    const position = bestSpot(d, rects, anchorFor(neighbours, rects), size, neighbours);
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
  for (let ring = 0; ring <= MAX_RING; ring++) {
    // Every cell on this ring is at least (ring - 1) cells from the anchor (the origin
    // is rounded to the grid), so once that exceeds the best score, nothing beats it.
    if (best && (ring - 1) * GRID > best.score) break;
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
  }
  if (best) return best.position;
  // Nothing free nearby: right of every box is always free.
  const right = Math.max(...others.map((r) => r.x + r.width));
  const top = Math.min(...others.map((r) => r.y));
  return { col: Math.ceil(right / GRID) + 2, row: Math.floor(top / GRID) };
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
