import { loadDiagram } from "@/analysis/load";
import type { Diagram } from "@/model/schema";
import { newUuid } from "@/model/uuid";

/** An example diagram in the Diagrams menu. */
export interface Example {
  key: string;
  title: string;
}

/**
 * The examples: diagrams drawn by the AI for the eval cases (src/evals, written by
 * `pnpm eval:report`). Loaded only when needed, so they stay out of the first page load.
 */
async function load(): Promise<Record<string, unknown>> {
  return (await import("./examples.json")).default;
}

/** The examples' keys and titles, in case order. */
export async function listExamples(): Promise<Example[]> {
  return Object.entries(await load()).flatMap(([key, raw]) => {
    const loaded = loadDiagram(raw);
    return loaded.ok ? [{ key, title: loaded.value.title }] : [];
  });
}

/**
 * A fresh copy of one example to work on, with its own id, so editing it never changes
 * the example. Null when there is no such example.
 */
export async function exampleCopy(key: string, now: string): Promise<Diagram | null> {
  const raw = (await load())[key];
  if (raw === undefined) return null;
  const loaded = loadDiagram(raw);
  if (!loaded.ok) return null;
  return { ...loaded.value, id: newUuid(), createdAt: now, updatedAt: now };
}
