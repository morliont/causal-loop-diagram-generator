import type { LabelledLoop } from "@/analysis/numbering";
import { getOwn } from "@/model/records";
import type { Diagram } from "@/model/schema";
import { DEFAULT_BEND } from "./arc";
import { boxRect, boxSize, rectCenter, rectsOverlap, type Point, type Rect } from "./grid";

/** With this many loops or fewer, every loop shows its marker on the canvas (spec §7). */
export const ALWAYS_SHOW_MARKERS = 8;
const MARKER_SPACING = 36;
const MARKER_NUDGE = 28;
/** Search steps around the centroid, in pixels, and how far out to look. */
const SEARCH_STEP = 8;
const SEARCH_RADIUS = 160;
/** Room a marker keeps from boxes, arcs, signs and other markers, in pixels. */
const MARKER_MARGIN = 6;

/** What a marker must not cover. */
export interface MarkerObstacles {
  boxes: readonly Rect[];
  /** Points along every arc, and every sign. */
  points: readonly Point[];
}

/** The marker's on-screen box ("R1 ⟳" in a 13px pill), centred on `at`. */
function markerRect(at: Point, label: string): Rect {
  const width = 26 + 8 * (label.length + 2);
  const height = 24;
  return { x: at.x - width / 2, y: at.y - height / 2, width, height };
}

/** Even-odd test: is `p` inside the polygon through `poly`? */
function insidePolygon(p: Point, poly: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      inside = !inside;
  }
  return inside;
}

/**
 * For a two-variable loop: inside the lens its two arcs enclose, approximated as the
 * band within DEFAULT_BEND × chord of the line between the two centres, between them.
 */
function betweenArcs(p: Point, [a, b]: readonly Point[]): boolean {
  const dx = b!.x - a!.x;
  const dy = b!.y - a!.y;
  const chord = Math.hypot(dx, dy);
  if (chord === 0) return false;
  const along = ((p.x - a!.x) * dx + (p.y - a!.y) * dy) / chord;
  const across = Math.abs((p.x - a!.x) * dy - (p.y - a!.y) * dx) / chord;
  return along > 0 && along < chord && across <= DEFAULT_BEND * chord;
}

/** Candidate spots: the centroid, then rings of growing radius, in a fixed order. */
function* around(c: Point): Generator<Point> {
  yield c;
  for (let r = SEARCH_STEP; r <= SEARCH_RADIUS; r += SEARCH_STEP) {
    const steps = Math.max(8, Math.round((2 * Math.PI * r) / SEARCH_STEP));
    for (let i = 0; i < steps; i++) {
      const a = (2 * Math.PI * i) / steps;
      yield { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) };
    }
  }
}

export interface LoopMarker {
  key: string;
  label: string;
  type: "R" | "B";
  name?: string;
  at: Point;
  /** Direction the loop turns on screen, for the ⟳ / ⟲ symbol. */
  clockwise: boolean;
}

/** Shoelace sum in screen coordinates (y down): positive means clockwise on screen. */
function signedArea(points: Point[]): number {
  let sum = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]!;
    sum += p.x * q.y - q.x * p.y;
  });
  return sum / 2;
}

/**
 * One marker per labelled loop, as close to the centroid of its variables' box centres
 * as possible: the nearest spot inside the loop (for three or more variables) where the
 * marker covers no box, arc, sign or earlier marker. Without `obstacles`, or when no
 * spot is free, the centroid is used, nudged down off earlier markers.
 */
export function loopMarkers(
  d: Diagram,
  loops: readonly LabelledLoop[],
  obstacles?: MarkerObstacles,
): LoopMarker[] {
  const placed: Point[] = [];
  const placedRects: Rect[] = [];
  return loops.map((loop) => {
    const centers = loop.variables.map((id) => {
      const v = getOwn(d.variables, id)!;
      return rectCenter(boxRect(v.position, boxSize(v.name)));
    });
    const at = {
      x: centers.reduce((s, p) => s + p.x, 0) / centers.length,
      y: centers.reduce((s, p) => s + p.y, 0) / centers.length,
    };
    const label = loop.label || "Balancing";
    const free = (p: Point) => {
      const r = markerRect(p, label);
      return (
        (centers.length < 3 ? betweenArcs(p, centers) : insidePolygon(p, centers)) &&
        !obstacles!.boxes.some((b) => rectsOverlap(r, b, MARKER_MARGIN)) &&
        !placedRects.some((b) => rectsOverlap(r, b, MARKER_MARGIN)) &&
        !obstacles!.points.some(
          (q) =>
            q.x > r.x - MARKER_MARGIN &&
            q.x < r.x + r.width + MARKER_MARGIN &&
            q.y > r.y - MARKER_MARGIN &&
            q.y < r.y + r.height + MARKER_MARGIN,
        )
      );
    };
    // Searching is for the few markers on show (spec §7); beyond that, centroids do.
    let spot: Point | undefined;
    if (obstacles && loops.length <= ALWAYS_SHOW_MARKERS)
      for (const p of around(at))
        if (free(p)) {
          spot = p;
          break;
        }
    if (spot) Object.assign(at, spot);
    else
      while (placed.some((p) => Math.hypot(p.x - at.x, p.y - at.y) < MARKER_SPACING)) {
        at.y += MARKER_NUDGE;
      }
    placed.push({ ...at });
    placedRects.push(markerRect(at, label));
    return {
      key: loop.key,
      label: loop.label,
      type: loop.type,
      ...(loop.name ? { name: loop.name } : {}),
      at,
      // Zero-area loops (two-variable or collinear) report clockwise: that is correct,
      // because their links bulge to the left of travel, which reads as clockwise.
      clockwise: signedArea(centers) >= 0,
    };
  });
}

/** Spec §7: all markers for ≤ 8 loops; otherwise only named loops and the active one. */
export function visibleMarkers(
  markers: readonly LoopMarker[],
  activeKey: string | null,
): LoopMarker[] {
  if (markers.length <= ALWAYS_SHOW_MARKERS) return [...markers];
  return markers.filter((m) => m.name !== undefined || m.key === activeKey);
}
