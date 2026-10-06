import { err, formatIssues, ok, type Result } from "./result";
import { diagramSchema, type Diagram } from "./schema";

export const CURRENT_SCHEMA_VERSION = 1;

type RawDiagram = Record<string, unknown>;

/**
 * migrations[n] upgrades a version-n diagram to version n+1.
 * Add an entry here whenever schemaVersion is increased.
 */
const migrations: Record<number, (raw: RawDiagram) => RawDiagram> = {};

/**
 * True if any object inside `value` has an own "__proto__" key (JSON.parse creates
 * those). zod would silently drop such keys, hiding a malformed file, so we reject it.
 */
function hasProtoKey(value: unknown): boolean {
  const seen = new Set<object>();
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const current = stack.pop();
    if (typeof current !== "object" || current === null || seen.has(current)) continue;
    seen.add(current);
    if (Object.hasOwn(current, "__proto__")) return true;
    for (const key of Object.keys(current)) stack.push((current as RawDiagram)[key]);
  }
  return false;
}

/** Upgrades and validates untrusted diagram data (storage or import). Never throws. */
export function parseDiagram(raw: unknown): Result<Diagram> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return err("not a diagram object");
  }
  if (hasProtoKey(raw)) return err('the diagram contains a forbidden "__proto__" key');
  let current = raw as RawDiagram;
  const declared = current.schemaVersion;
  if (typeof declared !== "number" || !Number.isInteger(declared) || declared < 1) {
    return err("missing or invalid schemaVersion");
  }
  if (declared > CURRENT_SCHEMA_VERSION) {
    return err(`this diagram was made by a newer version of the app (schema ${declared})`);
  }
  let version: number = declared;
  while (version < CURRENT_SCHEMA_VERSION) {
    const migrate = migrations[version];
    if (!migrate) return err(`no migration from schema ${version}`);
    current = migrate(current);
    const next = current.schemaVersion;
    if (typeof next !== "number" || next <= version) return err(`migration from ${version} failed`);
    version = next;
  }
  try {
    const parsed = diagramSchema.safeParse(current);
    return parsed.success ? ok(parsed.data) : err(formatIssues(parsed.error));
  } catch (error) {
    // Defensive: validation is meant to be total; never let a bug crash a load or import.
    return err(`invalid diagram (${error instanceof Error ? error.message : "unknown error"})`);
  }
}
