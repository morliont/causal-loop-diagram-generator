import { err, formatIssues, ok, type Result } from "./result";
import { diagramSchema, type Diagram } from "./schema";

export const CURRENT_SCHEMA_VERSION = 1;

type RawDiagram = Record<string, unknown>;

/**
 * migrations[n] upgrades a version-n diagram to version n+1.
 * Add an entry here whenever schemaVersion is increased.
 */
const migrations: Record<number, (raw: RawDiagram) => RawDiagram> = {};

/** Upgrades and validates untrusted diagram data (storage or import). */
export function parseDiagram(raw: unknown): Result<Diagram> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return err("not a diagram object");
  }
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
  const parsed = diagramSchema.safeParse(current);
  return parsed.success ? ok(parsed.data) : err(formatIssues(parsed.error));
}
