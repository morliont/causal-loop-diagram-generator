import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceX,
  forceY,
  forceSimulation,
  type SimulationNodeDatum,
} from "d3-force";
import type { LoopAnalysis } from "@/analysis/loops";
import { compareIds } from "@/model/ids";
import type { Diagram, Position } from "@/model/schema";
import { boxRect, boxSize, GRID, rectsOverlap, type BoxSize, type Point } from "./grid";

/** Boxes, each grown by this margin, never intersect after Tidy up (spec §7: 1 cell). */
export const OVERLAP_MARGIN = GRID;

const FORCE_TICKS = 300;
const LINK_DISTANCE = 170;
const CHARGE = -700;

interface Node extends SimulationNodeDatum {
  id: string;
  x: number;
  y: number;
}

const centroid = (points: Point[]): Point =>
  points.length === 0
    ? { x: 0, y: 0 }
    : {
        x: points.reduce((s, p) => s + p.x, 0) / points.length,
        y: points.reduce((s, p) => s + p.y, 0) / points.length,
      };

/** Circle radius that gives each of `count` variables roughly `spacing` pixels of arc. */
const radiusFor = (count: number, spacing: number, min: number) =>
  Math.max(min, (count * spacing) / (2 * Math.PI));

/**
 * Initial centres (pixels): the longest loop on a circle in loop order; each further loop
 * (longest first) as a smaller circle attached to the variables it shares with placed
 * loops, on the side facing away from the overall centre; remaining variables next to
 * their placed neighbours. Deterministic.
 */
export function seedPositions(d: Diagram, analysis: LoopAnalysis): Map<string, Point> {
  const ids = Object.keys(d.variables).sort(compareIds);
  const placed = new Map<string, Point>();
  const loops = [...analysis.loops].sort(
    (p, q) => q.variables.length - p.variables.length || (p.key < q.key ? -1 : 1),
  );

  const placeOnCircle = (order: string[], center: Point, radius: number, startAngle: number) => {
    order.forEach((id, i) => {
      if (placed.has(id)) return;
      const angle = startAngle + (2 * Math.PI * i) / order.length;
      placed.set(id, {
        x: center.x + radius * Math.cos(angle),
        y: center.y + radius * Math.sin(angle),
      });
    });
  };

  for (const loop of loops) {
    const vars = loop.variables;
    if (vars.every((id) => placed.has(id))) continue;
    if (placed.size === 0) {
      placeOnCircle(vars, { x: 0, y: 0 }, radiusFor(vars.length, 190, 140), -Math.PI / 2);
      continue;
    }
    const shared = vars.filter((id) => placed.has(id));
    const radius = radiusFor(vars.length, 160, 110);
    const overall = centroid([...placed.values()]);
    if (shared.length === 0) {
      const maxX = Math.max(...[...placed.values()].map((p) => p.x));
      placeOnCircle(vars, { x: maxX + radius + 200, y: overall.y }, radius, -Math.PI / 2);
      continue;
    }
    const anchor = centroid(shared.map((id) => placed.get(id)!));
    let dir = { x: anchor.x - overall.x, y: anchor.y - overall.y };
    const len = Math.hypot(dir.x, dir.y);
    dir = len < 1 ? { x: 1, y: 0 } : { x: dir.x / len, y: dir.y / len };
    const center = { x: anchor.x + dir.x * radius, y: anchor.y + dir.y * radius };
    // Rotate the loop so its first shared variable sits on the side facing the anchor.
    const firstShared = vars.indexOf(shared[0]!);
    const order = [...vars.slice(firstShared), ...vars.slice(0, firstShared)];
    placeOnCircle(order, center, radius, Math.atan2(-dir.y, -dir.x));
  }

  const neighbours = (id: string) =>
    Object.values(d.links)
      .filter((l) => l.from === id || l.to === id)
      .map((l) => (l.from === id ? l.to : l.from));

  // Unlinked variables go in rows of four below everything placed before this phase.
  const UNLINKED_PER_ROW = 4;
  const before = [...placed.values()];
  const unlinkedBaseY = (before.length ? Math.max(...before.map((p) => p.y)) : 0) + 200;
  const unlinkedMinX = before.length ? Math.min(...before.map((p) => p.x)) : 0;
  let unlinked = 0;

  let pending = ids.filter((id) => !placed.has(id));
  while (pending.length > 0) {
    const ranked = pending
      .map((id) => ({ id, near: neighbours(id).filter((n) => placed.has(n)) }))
      .sort((p, q) => q.near.length - p.near.length || compareIds(p.id, q.id));
    const next = ranked[0]!;
    const overall = centroid([...placed.values()]);
    if (next.near.length === 0) {
      placed.set(next.id, {
        x: unlinkedMinX + (unlinked % UNLINKED_PER_ROW) * 200,
        y: unlinkedBaseY + Math.floor(unlinked / UNLINKED_PER_ROW) * 160,
      });
      unlinked++;
    } else {
      const anchor = centroid(next.near.map((n) => placed.get(n)!));
      let dir = { x: anchor.x - overall.x, y: anchor.y - overall.y };
      const len = Math.hypot(dir.x, dir.y);
      dir = len < 1 ? { x: 0, y: 1 } : { x: dir.x / len, y: dir.y / len };
      placed.set(next.id, { x: anchor.x + dir.x * 180, y: anchor.y + dir.y * 180 });
    }
    pending = pending.filter((id) => id !== next.id);
  }
  return placed;
}

/** Short deterministic force simulation that evens out spacing (spec §7 step 4). */
export function refine(
  d: Diagram,
  seed: Map<string, Point>,
  sizes: Map<string, BoxSize>,
): Map<string, Point> {
  const ids = Object.keys(d.variables).sort(compareIds);
  const nodes: Node[] = ids.map((id) => ({ id, x: seed.get(id)!.x, y: seed.get(id)!.y }));
  const links = Object.values(d.links)
    .sort((p, q) => compareIds(p.id, q.id))
    .map((l) => ({ source: l.from, target: l.to }));
  const linked = new Set(links.flatMap((l) => [l.source, l.target]));
  const sim = forceSimulation(nodes)
    .force(
      "link",
      forceLink<Node, { source: string; target: string }>(links)
        .id((n) => n.id)
        .distance(LINK_DISTANCE)
        .strength(0.3),
    )
    .force("charge", forceManyBody<Node>().strength(CHARGE))
    .force(
      "collide",
      forceCollide<Node>((n) => {
        const s = sizes.get(n.id)!;
        return Math.hypot(s.cols * GRID, s.rows * GRID) / 2 + GRID;
      }),
    )
    // Unlinked variables have nothing holding them: tether them to their seed cell so the
    // repulsion cannot scatter them across the canvas.
    .force(
      "anchorX",
      forceX<Node>((n) => seed.get(n.id)!.x).strength((n) => (linked.has(n.id) ? 0 : 0.3)),
    )
    .force(
      "anchorY",
      forceY<Node>((n) => seed.get(n.id)!.y).strength((n) => (linked.has(n.id) ? 0 : 0.3)),
    )
    .stop();
  for (let i = 0; i < FORCE_TICKS; i++) sim.tick();
  return new Map(nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
}

/** Converts centres to grid positions and pushes boxes apart until the margin rule holds. */
export function snapToGrid(
  centers: Map<string, Point>,
  sizes: Map<string, BoxSize>,
): Record<string, Position> {
  const ids = [...centers.keys()].sort(compareIds);
  const pos: Record<string, Position> = {};
  for (const id of ids) {
    const c = centers.get(id)!;
    const s = sizes.get(id)!;
    pos[id] = {
      col: Math.round((c.x - (s.cols * GRID) / 2) / GRID),
      row: Math.round((c.y - (s.rows * GRID) / 2) / GRID),
    };
  }
  const rect = (id: string) => boxRect(pos[id]!, sizes.get(id)!);
  for (let iteration = 0; iteration < 1000; iteration++) {
    let moved = false;
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = ids[i]!;
        const b = ids[j]!;
        const ra = rect(a);
        const rb = rect(b);
        if (!rectsOverlap(ra, rb, OVERLAP_MARGIN)) continue;
        const dx = rb.x + rb.width / 2 - (ra.x + ra.width / 2);
        const dy = rb.y + rb.height / 2 - (ra.y + ra.height / 2);
        const horizontal =
          Math.abs(dx) / (ra.width + rb.width) >= Math.abs(dy) / (ra.height + rb.height);
        if (horizontal) {
          const step = dx >= 0 ? 1 : -1;
          pos[a] = { ...pos[a]!, col: pos[a]!.col - step };
          pos[b] = { ...pos[b]!, col: pos[b]!.col + step };
        } else {
          const step = dy >= 0 ? 1 : -1;
          pos[a] = { ...pos[a]!, row: pos[a]!.row - step };
          pos[b] = { ...pos[b]!, row: pos[b]!.row + step };
        }
        moved = true;
      }
    }
    if (!moved) break;
  }
  const minCol = Math.min(...ids.map((id) => pos[id]!.col));
  const minRow = Math.min(...ids.map((id) => pos[id]!.row));
  for (const id of ids)
    pos[id] = { col: pos[id]!.col - minCol + 2, row: pos[id]!.row - minRow + 2 };
  return pos;
}

/** Full Tidy up: new positions for every variable. Same input → same output. */
export function tidyPositions(d: Diagram, analysis: LoopAnalysis): Record<string, Position> {
  if (Object.keys(d.variables).length === 0) return {};
  const sizes = new Map(Object.values(d.variables).map((v) => [v.id, boxSize(v.name)]));
  return snapToGrid(refine(d, seedPositions(d, analysis), sizes), sizes);
}

/** Applies Tidy up to a diagram: new positions and every link back to the default bend. */
export function tidyDiagram(d: Diagram, analysis: LoopAnalysis): Diagram {
  const positions = tidyPositions(d, analysis);
  const variables = Object.fromEntries(
    Object.entries(d.variables).map(([id, v]) => [id, { ...v, position: positions[id]! }]),
  );
  const links = Object.fromEntries(
    Object.entries(d.links).map(([id, l]) => {
      const link = { ...l };
      delete link.bend;
      return [id, link];
    }),
  );
  return { ...d, variables, links };
}
