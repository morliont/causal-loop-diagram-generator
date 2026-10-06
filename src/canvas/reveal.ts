import type { Rect } from "@/layout/grid";

export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

/** Space kept around the revealed boxes, in screen pixels. */
const MARGIN = 32;
/** Below this free width the panel covers too much to move anything sensibly. */
const MIN_FREE_WIDTH = 200;

/**
 * The viewport that shows `bounds` (flow coordinates) in the part of the canvas not
 * covered by a panel on the right (`reservedRight` pixels), or null when the boxes
 * are already visible there. Keeps the zoom when they fit; otherwise zooms out, but
 * not below `minZoom` (then the centre of the boxes is shown).
 */
export function revealViewport(
  bounds: Rect,
  view: Viewport,
  canvas: { width: number; height: number },
  reservedRight: number,
  minZoom: number,
): Viewport | null {
  const free = { width: canvas.width - reservedRight, height: canvas.height };
  if (free.width < MIN_FREE_WIDTH) return null;
  const left = view.x + bounds.x * view.zoom;
  const top = view.y + bounds.y * view.zoom;
  const right = left + bounds.width * view.zoom;
  const bottom = top + bounds.height * view.zoom;
  if (left >= 0 && top >= 0 && right <= free.width && bottom <= free.height) return null;
  // Never below the canvas's minimum zoom: the next wheel tick would jump back.
  const zoom = Math.max(
    minZoom,
    Math.min(
      view.zoom,
      (free.width - 2 * MARGIN) / bounds.width,
      (free.height - 2 * MARGIN) / bounds.height,
    ),
  );
  return {
    zoom,
    x: free.width / 2 - (bounds.x + bounds.width / 2) * zoom,
    y: free.height / 2 - (bounds.y + bounds.height / 2) * zoom,
  };
}
