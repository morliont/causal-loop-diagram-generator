import type { Diagram } from "./schema";

export const DEFAULT_TITLE = "Untitled diagram";

export function createEmptyDiagram(opts: { id: string; now: string; title?: string }): Diagram {
  return {
    schemaVersion: 1,
    id: opts.id,
    title: opts.title ?? DEFAULT_TITLE,
    titleSetByUser: false,
    context: "",
    createdAt: opts.now,
    updatedAt: opts.now,
    counters: { nextVariable: 1, nextLink: 1, nextR: 1, nextB: 1 },
    variables: {},
    links: {},
    loops: {},
  };
}
