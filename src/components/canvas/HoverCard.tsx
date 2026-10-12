import { CARD_WIDTH, placeCard, type CardContent } from "@/canvas/hover";
import type { Rect } from "@/layout/grid";

/**
 * Read-only card next to a hovered box, link sign or loop marker (spec §7). Hidden
 * from assistive technology: the same text is in the inspector, which works by keyboard.
 */
export function HoverCard({
  content,
  target,
  container,
}: {
  content: CardContent;
  target: Rect;
  container: { width: number; height: number };
}) {
  const { x, y, above, maxHeight } = placeCard(target, container);
  return (
    <div
      className="cld-hovercard"
      aria-hidden
      style={{
        left: x,
        top: y,
        width: CARD_WIDTH,
        maxHeight,
        transform: `translate(-50%, ${above ? "-100%" : "0"})`,
      }}
    >
      <p className="cld-hovercard-title">{content.title}</p>
      {content.reading && <p className="cld-hovercard-reading">{content.reading}</p>}
      {content.text && <p>{content.text}</p>}
      {content.note && <p className="cld-hovercard-note">{content.note}</p>}
    </div>
  );
}
