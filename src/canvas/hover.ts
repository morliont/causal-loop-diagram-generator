import type { LabelledLoop } from "@/analysis/numbering";
import { boxSize, type Rect } from "@/layout/grid";
import { getOwn } from "@/model/records";
import type { Diagram } from "@/model/schema";
import { signReading } from "./inspect";

/** What the pointer rests on: a box, a link's sign, a link's delay mark or a loop marker. */
export interface HoverTarget {
  /** For "delay", `id` is the link's id. */
  kind: "variable" | "link" | "delay" | "loop";
  id: string;
}

/** What the delay mark means (spec §7): the whole card for the mark, and in the legend. */
export const DELAY_NOTE = "∥ marks a delay: the effect takes noticeably longer to show.";

/**
 * Hover card text (spec §7): a title, an optional generated line and the user's text.
 * The delay mark's card is just one line of text.
 */
export interface CardContent {
  title?: string;
  reading?: string;
  text?: string;
}

/** The card for a target, or null when it would only repeat what is on the canvas. */
export function hoverCard(
  d: Diagram,
  loops: readonly LabelledLoop[],
  target: HoverTarget,
): CardContent | null {
  switch (target.kind) {
    case "variable": {
      const variable = getOwn(d.variables, target.id);
      if (!variable) return null;
      // Cut means the box ends in "…"; a long word split over lines is not cut.
      const cut = boxSize(variable.name).lines.at(-1)?.endsWith("…") ?? false;
      if (!variable.description && !cut) return null;
      return {
        title: variable.name,
        ...(variable.description ? { text: variable.description } : {}),
      };
    }
    case "link": {
      const link = getOwn(d.links, target.id);
      if (!link) return null;
      const cause = getOwn(d.variables, link.from)?.name ?? link.from;
      const effect = getOwn(d.variables, link.to)?.name ?? link.to;
      return {
        title: `${cause} → ${effect}`,
        reading: signReading(link.polarity, link.delay, cause, effect),
        ...(link.explanation ? { text: link.explanation } : {}),
      };
    }
    case "delay":
      return getOwn(d.links, target.id)?.delay ? { text: DELAY_NOTE } : null;
    case "loop": {
      const loop = loops.find((l) => l.key === target.id);
      if (!loop) return null;
      const kind = loop.type === "R" ? "Reinforcing loop" : "Balancing loop";
      return {
        title: loop.name ? `${loop.label} ${loop.name}` : loop.label,
        reading: kind,
        ...(loop.description ? { text: loop.description } : {}),
      };
    }
  }
}

export const CARD_WIDTH = 296;
/** Room a card usually needs; below the element unless that does not fit. */
const CARD_ROOM = 180;
const GAP = 8;

/**
 * Where to put a card for an element (both in the canvas's pixel coordinates): x is
 * the card's centre, y its top edge (below) or bottom edge (`above`); `maxHeight`
 * keeps it inside the canvas (longer text is cut off; the inspector shows all of it).
 */
export function placeCard(
  target: Rect,
  container: { width: number; height: number },
): { x: number; y: number; above: boolean; maxHeight: number } {
  const half = CARD_WIDTH / 2;
  const centre = target.x + target.width / 2;
  const x = Math.min(Math.max(centre, half + GAP), container.width - half - GAP);
  const below = target.y + target.height + GAP;
  const above = below + CARD_ROOM > container.height && target.y - GAP > container.height - below;
  return above
    ? { x, y: target.y - GAP, above, maxHeight: target.y - 2 * GAP }
    : { x, y: below, above, maxHeight: container.height - below - GAP };
}
