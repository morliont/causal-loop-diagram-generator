import type { Position } from "@/model/schema";

/** Grid cell size in pixels at 100% zoom (spec §7). */
export const GRID = 24;

/** Text metrics used to size variable boxes. Must match the canvas font (14px). */
export const BOX_TEXT = {
  charWidth: 7.5,
  lineHeight: 18,
  paddingX: 12,
  minCols: 4,
  maxCols: 10,
  maxLines: 3,
} as const;

export interface BoxSize {
  cols: number;
  rows: number;
  /** The name split into display lines (at most 3; the last ends with "…" if cut). */
  lines: string[];
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

const MAX_CHARS = Math.floor(
  (BOX_TEXT.maxCols * GRID - 2 * BOX_TEXT.paddingX) / BOX_TEXT.charWidth,
);

/** Word-wraps a name to at most `maxLines` lines of `maxChars`; long words are split. */
export function wrapName(name: string, maxChars: number = MAX_CHARS): string[] {
  const words = name.split(" ").flatMap((word) => {
    const parts: string[] = [];
    for (let i = 0; i < word.length; i += maxChars) parts.push(word.slice(i, i + maxChars));
    return parts.length ? parts : [""];
  });
  const lines: string[] = [];
  for (const word of words) {
    const last = lines.at(-1);
    if (last !== undefined && `${last} ${word}`.length <= maxChars)
      lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  if (lines.length <= BOX_TEXT.maxLines) return lines;
  const kept = lines.slice(0, BOX_TEXT.maxLines);
  const lastLine = kept[BOX_TEXT.maxLines - 1]!;
  kept[BOX_TEXT.maxLines - 1] = `${lastLine.slice(0, maxChars - 1)}…`;
  return kept;
}

/** Box size in grid cells: 4–10 columns wide, one row per text line plus one. */
export function boxSize(name: string): BoxSize {
  const lines = wrapName(name);
  const widest = Math.max(...lines.map((l) => l.length));
  const cols = Math.min(
    BOX_TEXT.maxCols,
    Math.max(
      BOX_TEXT.minCols,
      Math.ceil((widest * BOX_TEXT.charWidth + 2 * BOX_TEXT.paddingX) / GRID),
    ),
  );
  return { cols, rows: lines.length + 1, lines };
}

/** Pixel rectangle of a variable box. */
export function boxRect(position: Position, size: BoxSize): Rect {
  return {
    x: position.col * GRID,
    y: position.row * GRID,
    width: size.cols * GRID,
    height: size.rows * GRID,
  };
}

export function rectCenter(rect: Rect): Point {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

/** True if two rects, each grown by `margin` pixels on every side, intersect. */
export function rectsOverlap(a: Rect, b: Rect, margin = 0): boolean {
  return (
    a.x - margin < b.x + b.width + margin &&
    b.x - margin < a.x + a.width + margin &&
    a.y - margin < b.y + b.height + margin &&
    b.y - margin < a.y + a.height + margin
  );
}
