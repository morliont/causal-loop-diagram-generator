import type { Point, Rect } from "@/layout/grid";
import type { LoopWalk } from "./inspect";

export interface WalkBadge {
  id: string;
  kind: "step" | "return";
  text: string;
  /** Badge centre in flow coordinates: a corner of the variable's box. */
  at: Point;
}

/**
 * Spec §7: the selected loop's walk drawn on the canvas. Each step gets "n ↑/↓" at its
 * box's top-right corner; the start also gets "back ↑/↓" at its bottom-right corner.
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
        at: { x: r.x + r.width, y: r.y },
      });
  });
  const r = rects.get(walk.returns.id);
  if (r)
    badges.push({
      id: walk.returns.id,
      kind: "return",
      text: `back ${arrow(walk.returns.up)}`,
      at: { x: r.x + r.width, y: r.y + r.height },
    });
  return badges;
}
