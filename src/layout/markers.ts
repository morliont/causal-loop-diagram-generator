import type { LabelledLoop } from "@/analysis/numbering";
import { getOwn } from "@/model/records";
import type { Diagram } from "@/model/schema";
import { boxRect, boxSize, rectCenter, type Point } from "./grid";

/** With this many loops or fewer, every loop shows its marker on the canvas (spec §7). */
export const ALWAYS_SHOW_MARKERS = 8;
const MARKER_SPACING = 36;
const MARKER_NUDGE = 28;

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
 * One marker per labelled loop at the centroid of its variables' box centres, nudged
 * down when it would sit on top of an earlier marker (loops sharing variables often
 * have nearly the same centroid).
 */
export function loopMarkers(d: Diagram, loops: readonly LabelledLoop[]): LoopMarker[] {
  const placed: Point[] = [];
  return loops.map((loop) => {
    const centers = loop.variables.map((id) => {
      const v = getOwn(d.variables, id)!;
      return rectCenter(boxRect(v.position, boxSize(v.name)));
    });
    const at = {
      x: centers.reduce((s, p) => s + p.x, 0) / centers.length,
      y: centers.reduce((s, p) => s + p.y, 0) / centers.length,
    };
    while (placed.some((p) => Math.hypot(p.x - at.x, p.y - at.y) < MARKER_SPACING)) {
      at.y += MARKER_NUDGE;
    }
    placed.push({ ...at });
    return {
      key: loop.key,
      label: loop.label,
      type: loop.type,
      ...(loop.name ? { name: loop.name } : {}),
      at,
      // Zero-area loops (two-variable or collinear) report clockwise: that is correct,
      // because every link bulges to the left of travel, which reads as clockwise.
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
