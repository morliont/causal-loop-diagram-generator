import { findLoops } from "@/analysis/loops";
import { labelLoops, type LabelledLoop } from "@/analysis/numbering";
import { arcGeometry, type ArcGeometry } from "@/layout/arc";
import { boxRect, boxSize, type Rect } from "@/layout/grid";
import { loopMarkers, type LoopMarker } from "@/layout/markers";
import { compareIds } from "@/model/ids";
import type { Diagram, Polarity } from "@/model/schema";

export interface VariableView {
  id: string;
  name: string;
  lines: string[];
  rect: Rect;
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

/** Everything the canvas draws, derived from a diagram. Pure. */
export function buildView(d: Diagram): DiagramView {
  const analysis = findLoops(d);
  const loops = labelLoops(d, analysis);
  const variables = Object.values(d.variables)
    .sort((a, b) => compareIds(a.id, b.id))
    .map((v) => {
      const size = boxSize(v.name);
      return { id: v.id, name: v.name, lines: size.lines, rect: boxRect(v.position, size) };
    });
  const rects = new Map(variables.map((v) => [v.id, v.rect]));
  const links = Object.values(d.links)
    .sort((a, b) => compareIds(a.id, b.id))
    .map((l) => ({
      id: l.id,
      from: l.from,
      to: l.to,
      polarity: l.polarity,
      delay: l.delay,
      geometry: arcGeometry(rects.get(l.from)!, rects.get(l.to)!, l.bend),
      loopKeys: loops.filter((loop) => loop.links.includes(l.id)).map((loop) => loop.key),
    }));
  return { variables, links, loops, markers: loopMarkers(d, loops), complete: analysis.complete };
}
