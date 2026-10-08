import { parseDiagram } from "@/model/migrations";
import { ok, type Result } from "@/model/result";
import type { Diagram } from "@/model/schema";
import { findLoops } from "./loops";
import { numberLoops } from "./numbering";

/**
 * Untrusted diagram data (storage, import) → a diagram ready to show: parsed, migrated
 * and validated (parseDiagram), then every loop numbered. A hand-made or older file
 * may lack loop numbers, and a loop without one would show without a label.
 */
export function loadDiagram(raw: unknown): Result<Diagram> {
  const parsed = parseDiagram(raw);
  if (!parsed.ok) return parsed;
  return ok(numberLoops(parsed.value, findLoops(parsed.value)));
}
