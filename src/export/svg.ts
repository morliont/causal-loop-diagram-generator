import { buildView } from "@/canvas/view";
import { visibleMarkers } from "@/layout/markers";
import type { Point, Rect } from "@/layout/grid";
import type { Diagram } from "@/model/schema";

/**
 * Colours of the exported picture: always the light theme, since pictures go into
 * documents and slides. They match the canvas tokens in globals.css.
 */
const COLOURS = {
  background: "#ffffff",
  text: "#1c1917",
  muted: "#78716c",
  border: "#d6d3d1",
  link: "#57534e",
  plus: "#15803d",
  minus: "#b91c1c",
  R: "#1d4ed8",
  B: "#b45309",
};
const FONT = `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
/** Room around the drawing and above it for the title, in pixels. */
const MARGIN = 32;
const TITLE_ROOM = 44;

export interface ExportedSvg {
  svg: string;
  width: number;
  height: number;
}

const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
const n = (v: number) => Number(v.toFixed(2)).toString();

/** The loop marker's pill around "R1 ⟳", sized like the canvas marker (layout/markers). */
function markerBox(at: Point, label: string): Rect {
  const width = 26 + 8 * (label.length + 2);
  return { x: at.x - width / 2, y: at.y - 12, width, height: 24 };
}

/**
 * Spec §8 export: the diagram as a standalone SVG, drawn from the model with the same
 * geometry as the canvas (boxes, arcs, signs, delay marks, loop markers) and the title
 * on top. Never the selection or other UI. Pure, so it can be tested and reused.
 */
export function diagramSvg(d: Diagram): ExportedSvg {
  const view = buildView(d);
  // The same markers the canvas shows when nothing is hovered or selected (spec §7).
  const markers = visibleMarkers(view.markers, null).map((m) => {
    const label = m.label || (m.type === "R" ? "Reinforcing" : "Balancing");
    const text = `${label} ${m.clockwise ? "⟳" : "⟲"}`;
    return { ...m, text, box: markerBox(m.at, label) };
  });

  // Everything drawn, so nothing is cut off.
  const xs: number[] = [];
  const ys: number[] = [];
  const add = (r: Rect) => {
    xs.push(r.x, r.x + r.width);
    ys.push(r.y, r.y + r.height);
  };
  view.variables.forEach((v) => add(v.rect));
  markers.forEach((m) => add(m.box));
  for (const l of view.links) {
    if (!l.geometry) continue;
    l.geometry.samples.forEach((p) => add({ x: p.x, y: p.y, width: 0, height: 0 }));
    add({ x: l.geometry.signAt.x - 8, y: l.geometry.signAt.y - 10, width: 16, height: 20 });
  }
  const empty = xs.length === 0;
  const minX = empty ? 0 : Math.min(...xs);
  const minY = empty ? 0 : Math.min(...ys);
  const drawingWidth = empty ? 0 : Math.max(...xs) - minX;
  const drawingHeight = empty ? 0 : Math.max(...ys) - minY;
  // Generous: 18px semibold capitals or non-Latin script run wider than average text.
  const titleWidth = 13 * d.title.length;
  const width = Math.ceil(Math.max(drawingWidth, titleWidth) + 2 * MARGIN);
  const height = Math.ceil(drawingHeight + 2 * MARGIN + TITLE_ROOM);
  // Diagram coordinates → picture coordinates.
  const dx = MARGIN - minX;
  const dy = MARGIN + TITLE_ROOM - minY;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family='${FONT}'>`,
    `<title>${esc(d.title)}</title>`,
    // React Flow's ArrowClosed at size 16, as on the canvas.
    `<defs><marker id="arrow" viewBox="-10 -10 20 20" refX="0" refY="0" markerWidth="16" markerHeight="16" markerUnits="strokeWidth" orient="auto-start-reverse"><polyline points="-5,-4 0,0 -5,4 -5,-4" fill="${COLOURS.link}" stroke="${COLOURS.link}" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>`,
    `<rect width="100%" height="100%" fill="${COLOURS.background}"/>`,
    `<text x="${MARGIN}" y="${MARGIN + 18}" font-size="18" font-weight="600" fill="${COLOURS.text}">${esc(d.title)}</text>`,
    `<g transform="translate(${n(dx)} ${n(dy)})">`,
  );

  for (const l of view.links) {
    const g = l.geometry;
    if (!g) continue;
    parts.push(
      `<path d="${g.path}" fill="none" stroke="${COLOURS.link}" stroke-width="1.6" marker-end="url(#arrow)"/>`,
    );
    if (l.delay) {
      const ux = Math.cos(g.midAngle);
      const uy = Math.sin(g.midAngle);
      for (const offset of [-3, 3]) {
        const cx = g.mid.x + ux * offset;
        const cy = g.mid.y + uy * offset;
        parts.push(
          `<line x1="${n(cx - uy * 7)}" y1="${n(cy + ux * 7)}" x2="${n(cx + uy * 7)}" y2="${n(cy - ux * 7)}" stroke="${COLOURS.link}" stroke-width="1.8"/>`,
        );
      }
    }
    const plus = l.polarity === "+";
    parts.push(
      `<text x="${n(g.signAt.x)}" y="${n(g.signAt.y)}" text-anchor="middle" dy="0.35em" font-size="16" font-weight="700" fill="${plus ? COLOURS.plus : COLOURS.minus}">${plus ? "+" : "−"}</text>`,
    );
  }

  for (const v of view.variables) {
    const { x, y, width: w, height: h } = v.rect;
    parts.push(
      `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="10" fill="${COLOURS.background}" stroke="${COLOURS.border}" stroke-width="1.5"/>`,
    );
    const top = y + h / 2 - ((v.lines.length - 1) * 18) / 2;
    v.lines.forEach((line, i) => {
      parts.push(
        `<text x="${n(x + w / 2)}" y="${n(top + i * 18)}" text-anchor="middle" dy="0.35em" font-size="14" fill="${COLOURS.text}">${esc(line)}</text>`,
      );
    });
  }

  for (const m of markers) {
    const colour = m.type === "R" ? COLOURS.R : COLOURS.B;
    parts.push(
      `<rect x="${n(m.box.x)}" y="${n(m.box.y)}" width="${n(m.box.width)}" height="${n(m.box.height)}" rx="12" fill="${COLOURS.background}" stroke="${colour}" stroke-width="1.5"/>`,
      `<text x="${n(m.at.x)}" y="${n(m.at.y)}" text-anchor="middle" dy="0.35em" font-size="13" font-weight="700" fill="${colour}">${esc(m.text)}</text>`,
    );
  }

  parts.push(`</g></svg>`);
  return { svg: parts.join("\n"), width, height };
}

/** A safe file name from the title, e.g. "Support overload" → "support-overload". */
export function exportFileName(title: string, extension: "png" | "svg"): string {
  const base = title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${base || "diagram"}.${extension}`;
}
