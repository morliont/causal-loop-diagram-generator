import { findLoops } from "@/analysis/loops";
import { labelLoops, type LabelledLoop } from "@/analysis/numbering";
import { loopBends } from "@/layout/bends";
import { clearBends, placeSigns } from "@/layout/clearance";
import { arcGeometry, type ArcGeometry } from "@/layout/arc";
import { boxRect, boxSize, type Point, type Rect } from "@/layout/grid";
import { loopMarkers, type LoopMarker } from "@/layout/markers";
import { compareIds } from "@/model/ids";
import type { Diagram, Polarity } from "@/model/schema";

export interface VariableView {
  id: string;
  name: string;
  lines: string[];
  rect: Rect;
  /** The person pinned it (#72); the canvas marks it, and assistant edits leave it alone. */
  locked: boolean;
}

export interface LinkView {
  id: string;
  from: string;
  to: string;
  polarity: Polarity;
  delay: boolean;
  geometry: ArcGeometry | null;
  /** Keys of the loops this link belongs to (for highlighting). */
  loopKeys: string[];
}

export interface DiagramView {
  variables: VariableView[];
  links: LinkView[];
  loops: LabelledLoop[];
  markers: LoopMarker[];
  /** False when loop analysis hit its cap (spec §4): show "partially analysed". */
  complete: boolean;
}

/** The part of the view that depends on structure only, not on positions. */
export interface ViewAnalysis {
  loops: LabelledLoop[];
  complete: boolean;
}

/**
 * Everything loop analysis reads (variable ids, links, loop entries) and nothing it
 * does not (positions, names, title, timestamps). Equal keys give equal analyses.
 */
export function structureKey(d: Diagram): string {
  return JSON.stringify([
    Object.keys(d.variables).sort(compareIds),
    Object.values(d.links)
      .sort((a, b) => compareIds(a.id, b.id))
      .map((l) => [l.id, l.from, l.to, l.polarity]),
    Object.entries(d.loops).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  ]);
}

/**
 * Finds and labels the loops. Moving variables never changes the result. The canvas
 * caches this per `structureKey`: anything read here must be part of that key.
 */
export function analyseView(d: Diagram): ViewAnalysis {
  const analysis = findLoops(d);
  return { loops: labelLoops(d, analysis), complete: analysis.complete };
}

/**
 * Everything the canvas draws, derived from a diagram. Pure. Pass the analysis of a
 * diagram with the same structure to skip loop finding, e.g. on every step of a drag.
 */
export function buildView(d: Diagram, analysis: ViewAnalysis = analyseView(d)): DiagramView {
  const { loops, complete } = analysis;
  const variables = Object.values(d.variables)
    .sort((a, b) => compareIds(a.id, b.id))
    .map((v) => {
      const size = boxSize(v.name);
      return {
        id: v.id,
        name: v.name,
        lines: size.lines,
        rect: boxRect(v.position, size),
        locked: v.locked === true,
      };
    });
  const rects = new Map(variables.map((v) => [v.id, v.rect]));
  const sorted = Object.values(d.links).sort((a, b) => compareIds(a.id, b.id));
  const bends = clearBends(sorted, loopBends(sorted, loops, rects), rects);
  const arcs = sorted.map((l) => ({
    id: l.id,
    geometry: arcGeometry(rects.get(l.from)!, rects.get(l.to)!, l.bend ?? bends.get(l.id)),
    delay: l.delay,
  }));
  const signs = placeSigns(arcs, rects.values());
  const links = sorted.map((l, i) => ({
    id: l.id,
    from: l.from,
    to: l.to,
    polarity: l.polarity,
    delay: l.delay,
    geometry: withSign(arcs[i]!.geometry, signs.get(l.id)),
    loopKeys: loops.filter((loop) => loop.links.includes(l.id)).map((loop) => loop.key),
  }));
  const obstacles = {
    boxes: variables.map((v) => v.rect),
    points: [...arcs.flatMap((a) => a.geometry?.samples ?? []), ...signs.values()],
  };
  return { variables, links, loops, markers: loopMarkers(d, loops, obstacles), complete };
}

const withSign = (g: ArcGeometry | null, signAt: Point | undefined): ArcGeometry | null =>
  g && signAt ? { ...g, signAt } : g;
