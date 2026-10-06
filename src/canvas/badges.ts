import type { Point, Rect } from "@/layout/grid";
import type { LoopWalk } from "./inspect";

/** Badges sit just outside the box corner, clear of the box text and link signs. */
export const BADGE_LIFT = 6;

export interface WalkBadge {
  id: string;
  kind: "step" | "return";
  text: string;
  /** Badge centre in flow coordinates: a corner of the variable's box. */
  at: Point;
}

/**
 * Spec §7: the selected loop's walk drawn on the canvas. Each step gets "n ↑/↓" just
 * above its box's top-right corner; the start also gets the final step "n+1 ↑/↓"
 * just below its bottom-right corner, where the walk comes back.
 */
export function walkBadges(
  walk: LoopWalk,
  variables: readonly { id: string; rect: Rect }[],
): WalkBadge[] {
  const rects = new Map(variables.map((v) => [v.id, v.rect]));
  const arrow = (up: boolean) => (up ? "↑" : "↓");
  const badges: WalkBadge[] = [];
  walk.steps.forEach((step, i) => {
    const r = rects.get(step.id);
    if (r)
      badges.push({
        id: step.id,
        kind: "step",
        text: `${i + 1} ${arrow(step.up)}`,
        at: { x: r.x + r.width, y: r.y - BADGE_LIFT },
      });
  });
  const r = rects.get(walk.returns.id);
  if (r)
    badges.push({
      id: walk.returns.id,
      kind: "return",
      // The walk continues its numbering: step n+1 lands back on the start.
      text: `${walk.steps.length + 1} ${arrow(walk.returns.up)}`,
      at: { x: r.x + r.width, y: r.y + r.height + BADGE_LIFT },
    });
  return badges;
}
