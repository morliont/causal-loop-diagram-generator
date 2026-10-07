import { CAPS } from "@/model/caps";
import { compareIds, idNumber } from "@/model/ids";
import type { Diagram, Link, Polarity } from "@/model/schema";

export type LoopType = "R" | "B";

export interface Loop {
  key: string;
  variables: string[];
  links: string[];
  type: LoopType;
}

export interface LoopAnalysis {
  loops: Loop[];
  /** False when a cap stopped the search; more loops may exist. */
  complete: boolean;
}

export interface LoopLimits {
  maxLoops: number;
  maxSteps: number;
}

const DEFAULT_LIMITS: LoopLimits = {
  maxLoops: CAPS.maxLoops,
  maxSteps: CAPS.maxLoopSearchSteps,
};

export function loopType(polarities: readonly Polarity[]): LoopType {
  return polarities.filter((p) => p === "-").length % 2 === 1 ? "B" : "R";
}

/**
 * Deterministic loop enumeration. For each start variable (in numeric id order) a
 * depth-first search follows outgoing links (in numeric id order) through variables
 * with a higher id only, so every loop is found exactly once, starting at its lowest
 * id — which is already its canonical key. Stops at the loop or step cap.
 */
export function findLoops(d: Diagram, limits: LoopLimits = DEFAULT_LIMITS): LoopAnalysis {
  const varIds = Object.keys(d.variables).sort(compareIds);
  const outgoing = new Map<string, Link[]>(varIds.map((id) => [id, []]));
  for (const link of Object.values(d.links).sort((a, b) => compareIds(a.id, b.id))) {
    outgoing.get(link.from)?.push(link);
  }

  const loops: Loop[] = [];
  let steps = 0;
  let stopped = false;

  for (const start of varIds) {
    const startNumber = idNumber(start);
    const pathVars = [start];
    const pathLinks: Link[] = [];
    const onPath = new Set([start]);

    const visit = (node: string): void => {
      for (const link of outgoing.get(node) ?? []) {
        if (stopped) return;
        steps += 1;
        if (steps > limits.maxSteps) {
          stopped = true;
          return;
        }
        if (link.to === start) {
          // Only a loop beyond the cap makes the result partial; exactly maxLoops is complete.
          if (loops.length >= limits.maxLoops) {
            stopped = true;
            return;
          }
          const links = [...pathLinks, link];
          loops.push({
            key: pathVars.join(">"),
            variables: [...pathVars],
            links: links.map((l) => l.id),
            type: loopType(links.map((l) => l.polarity)),
          });
          continue;
        }
        if (idNumber(link.to) < startNumber || onPath.has(link.to)) continue;
        pathVars.push(link.to);
        pathLinks.push(link);
        onPath.add(link.to);
        visit(link.to);
        pathVars.pop();
        pathLinks.pop();
        onPath.delete(link.to);
      }
    };

    visit(start);
    if (stopped) break;
  }

  return { loops, complete: !stopped };
}
