import { rectCenter, type Point, type Rect } from "./grid";

/** Default link bend: sagitta as a fraction of the chord length (spec §7). */
export const DEFAULT_BEND = 0.2;

/** Gap between an arrow's ends and the box borders, in pixels. */
const END_GAP = 4;
const SAMPLES = 120;

export interface ArcGeometry {
  /** SVG path data from the source box border to the target box border. */
  path: string;
  start: Point;
  end: Point;
  /** Where the polarity sign goes: near the arrowhead, on the outside of the curve. */
  signAt: Point;
  /** Midpoint of the visible arc and the tangent angle there (radians), for the delay mark. */
  mid: Point;
  midAngle: number;
  /** Points along the visible arc, for checking what it passes (layout/clearance.ts). */
  samples: Point[];
  /** +1 when the arc bulges to the left of travel, −1 to the right. */
  side: 1 | -1;
}

/** Half the length of a delay tick, and the gap between the two ticks' centres, in pixels. */
const DELAY_HALF_LENGTH = 9;
const DELAY_GAP = 7;

/**
 * The delay mark (spec §7): two short ticks across the middle of the arc, "∥".
 * Shared by the canvas and the exported picture.
 */
export function delayTicks(
  g: Pick<ArcGeometry, "mid" | "midAngle">,
): { x1: number; y1: number; x2: number; y2: number }[] {
  const ux = Math.cos(g.midAngle);
  const uy = Math.sin(g.midAngle);
  return [-DELAY_GAP / 2, DELAY_GAP / 2].map((offset) => {
    const cx = g.mid.x + ux * offset;
    const cy = g.mid.y + uy * offset;
    const h = DELAY_HALF_LENGTH;
    return { x1: cx - uy * h, y1: cy + ux * h, x2: cx + uy * h, y2: cy - ux * h };
  });
}

/** How far a sign sits from its arc, in pixels. */
export const SIGN_OFFSET = 12;

/**
 * Where a sign goes: `fraction` of the way along the arc, `SIGN_OFFSET` to one side
 * (+1 = the bulge side, the outside of the curve).
 */
export function signPosition(
  g: Pick<ArcGeometry, "samples" | "side">,
  fraction: number,
  outside: 1 | -1,
): Point {
  const s = g.samples;
  const i = Math.min(s.length - 2, Math.max(0, Math.round((s.length - 1) * fraction)));
  const p = s[i]!;
  const q = s[i + 1]!;
  const angle = Math.atan2(q.y - p.y, q.x - p.x);
  const k = SIGN_OFFSET * g.side * outside;
  return { x: p.x + Math.sin(angle) * k, y: p.y - Math.cos(angle) * k };
}

const inside = (p: Point, r: Rect, pad: number) =>
  p.x > r.x - pad && p.x < r.x + r.width + pad && p.y > r.y - pad && p.y < r.y + r.height + pad;

const mod = (a: number, m: number) => ((a % m) + m) % m;

/**
 * Circular arc from the centre of `from` to the centre of `to`, bulging to the left of the
 * direction of travel by `bend × chord length`, clipped where it leaves/enters the boxes.
 * Because every link bulges to its own left, A→B and B→A draw as two separate curves.
 * Returns null when the boxes overlap so much that no arc is visible.
 */
export function arcGeometry(from: Rect, to: Rect, bend: number = DEFAULT_BEND): ArcGeometry | null {
  const a = rectCenter(from);
  const b = rectCenter(to);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1) return null;
  const normal = { x: dy / chord, y: -dx / chord };
  const sagitta = bend * chord;

  let points: Point[];
  let circle: { cx: number; cy: number; r: number; sweep: number } | null = null;

  if (Math.abs(sagitta) < 0.5) {
    points = Array.from({ length: SAMPLES + 1 }, (_, i) => ({
      x: a.x + (dx * i) / SAMPLES,
      y: a.y + (dy * i) / SAMPLES,
    }));
  } else {
    const r = (chord * chord) / 4 / Math.abs(sagitta) / 2 + Math.abs(sagitta) / 2;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const offset = sagitta - Math.sign(sagitta) * r;
    const cx = mx + normal.x * offset;
    const cy = my + normal.y * offset;
    const peak = { x: mx + normal.x * sagitta, y: my + normal.y * sagitta };
    const angA = Math.atan2(a.y - cy, a.x - cx);
    const angB = Math.atan2(b.y - cy, b.x - cx);
    const angP = Math.atan2(peak.y - cy, peak.x - cx);
    const ccw = mod(angB - angA, 2 * Math.PI);
    const sweep = mod(angP - angA, 2 * Math.PI) < ccw ? ccw : ccw - 2 * Math.PI;
    circle = { cx, cy, r, sweep };
    points = Array.from({ length: SAMPLES + 1 }, (_, i) => {
      const t = angA + (sweep * i) / SAMPLES;
      return { x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) };
    });
  }

  const first = points.findIndex((p) => !inside(p, from, END_GAP));
  let last = -1;
  for (let i = points.length - 1; i >= 0; i--) {
    if (!inside(points[i]!, to, END_GAP)) {
      last = i;
      break;
    }
  }
  if (first < 0 || last <= first) return null;
  const visible = points.slice(first, last + 1);
  const start = visible[0]!;
  const end = visible.at(-1)!;

  let path: string;
  if (circle) {
    const span = (Math.abs(circle.sweep) * (last - first)) / SAMPLES;
    const largeArc = span > Math.PI ? 1 : 0;
    const sweepFlag = circle.sweep > 0 ? 1 : 0;
    const r = circle.r.toFixed(2);
    path = `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} ${sweepFlag} ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
  } else {
    path = `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} L ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
  }

  const at = (fraction: number) => {
    const i = Math.min(
      visible.length - 2,
      Math.max(0, Math.round((visible.length - 1) * fraction)),
    );
    const p = visible[i]!;
    const q = visible[i + 1]!;
    return { p, angle: Math.atan2(q.y - p.y, q.x - p.x) };
  };
  const side = bend >= 0 ? 1 : -1;
  const samples = visible.filter((_, i) => i % 4 === 0 || i === visible.length - 1);
  // Near the arrowhead, on the outside of the curve; clearance.ts may move it.
  const signAt = signPosition({ samples: visible, side }, 0.8, 1);
  const mid = at(0.5);

  return { path, start, end, signAt, mid: mid.p, midAngle: mid.angle, samples, side };
}
