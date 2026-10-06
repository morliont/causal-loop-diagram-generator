import { createEmptyDiagram } from "@/model/diagram";
import type { Diagram, Polarity } from "@/model/schema";

export const FIXED_ID = "00000000-0000-4000-8000-000000000000";
export const T0 = "2026-01-01T00:00:00.000Z";
export const T1 = "2026-01-01T00:01:00.000Z";

/**
 * Builds a diagram directly, bypassing commands. Variables get ids v1..vn in the
 * order given; links get l1..lm and refer to variables by name.
 */
export function makeDiagram(
  names: string[],
  links: Array<[from: string, to: string, polarity: Polarity, delay?: boolean]>,
): Diagram {
  const d = createEmptyDiagram({ id: FIXED_ID, now: T0 });
  const idByName = new Map<string, string>();
  names.forEach((name, i) => {
    const id = `v${i + 1}`;
    idByName.set(name, id);
    d.variables[id] = { id, name, position: { col: i * 6, row: 0 } };
  });
  links.forEach(([from, to, polarity, delay], i) => {
    const id = `l${i + 1}`;
    const fromId = idByName.get(from);
    const toId = idByName.get(to);
    if (!fromId || !toId) throw new Error(`Unknown variable in link ${from} -> ${to}`);
    d.links[id] = { id, from: fromId, to: toId, polarity, delay: delay ?? false };
  });
  d.counters.nextVariable = names.length + 1;
  d.counters.nextLink = links.length + 1;
  return d;
}
