import { CAPS } from "./caps";
import { idNumber, LINK_ID, LOOP_KEY, VAR_ID } from "./ids";
import { canonicalKey } from "./loopKey";
import { nameKey, normalizeName } from "./names";
import type { Diagram } from "./schema";

type Loose = Record<string, unknown>;

const isRecord = (value: unknown): value is Loose =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const entriesOf = (value: unknown): [string, Loose][] =>
  isRecord(value)
    ? Object.entries(value).filter((entry): entry is [string, Loose] => isRecord(entry[1]))
    : [];

const counterOf = (counters: unknown, name: string): number | undefined => {
  const value = isRecord(counters) ? counters[name] : undefined;
  return typeof value === "number" ? value : undefined;
};

/** Checks a stored text is a non-empty, normalised name. Returns a problem or null. */
function nameProblem(value: unknown, what: string): string | null {
  if (typeof value !== "string") return null; // reported by the shape schema
  if (value === "") return `${what} is empty`;
  if (value !== normalizeName(value)) return `${what} is not normalised`;
  return null;
}

/**
 * Cross-field rules a diagram must satisfy. Returns one message per problem.
 * Total: it also runs (via diagramSchema) on data whose shape failed validation, so it
 * must never throw, whatever it is given; shape problems are left to the schema.
 */
export function checkInvariants(diagram: Diagram): string[] {
  const d = diagram as unknown as Loose;
  const issues: string[] = [];
  const variables = entriesOf(d.variables);
  const links = entriesOf(d.links);
  const loops = entriesOf(d.loops);
  const nextVariable = counterOf(d.counters, "nextVariable");
  const nextLink = counterOf(d.counters, "nextLink");
  const nextNumber = { R: counterOf(d.counters, "nextR"), B: counterOf(d.counters, "nextB") };

  if (variables.length > CAPS.variables) {
    issues.push(`too many variables (${variables.length} > ${CAPS.variables})`);
  }
  if (links.length > CAPS.links) {
    issues.push(`too many links (${links.length} > ${CAPS.links})`);
  }
  if (loops.length > CAPS.loopEntries) {
    issues.push(`too many loop entries (${loops.length} > ${CAPS.loopEntries})`);
  }

  const title = nameProblem(d.title, "title");
  if (title) issues.push(title);

  const variableIds = new Set<string>();
  const owners = new Map<string, string>();
  for (const [key, variable] of variables) {
    if (!VAR_ID.test(key)) {
      issues.push(`invalid variable id ${JSON.stringify(key)}`);
      continue;
    }
    variableIds.add(key);
    if (key !== variable.id) issues.push(`variable key ${key} does not match its id`);
    if (nextVariable !== undefined && idNumber(key) >= nextVariable) {
      issues.push(`variable ${key} is not below its counter`);
    }
    const name = variable.name;
    if (typeof name !== "string") continue;
    const problem = nameProblem(name, `variable ${key} name`);
    if (problem) issues.push(problem);
    const owner = owners.get(nameKey(name));
    if (owner) issues.push(`duplicate name "${name}" (${owner}, ${key})`);
    else owners.set(nameKey(name), key);
  }

  const pairs = new Map<string, string>();
  for (const [key, link] of links) {
    if (!LINK_ID.test(key)) {
      issues.push(`invalid link id ${JSON.stringify(key)}`);
      continue;
    }
    if (key !== link.id) issues.push(`link key ${key} does not match its id`);
    if (nextLink !== undefined && idNumber(key) >= nextLink) {
      issues.push(`link ${key} is not below its counter`);
    }
    const { from, to } = link;
    if (typeof from !== "string" || typeof to !== "string") continue;
    if (!variableIds.has(from) || !variableIds.has(to)) {
      issues.push(`link ${key} references a missing variable`);
    }
    if (from === to) issues.push(`link ${key} links to itself`);
    const pair = `${from}>${to}`;
    const existing = pairs.get(pair);
    if (existing) issues.push(`link ${key} duplicates ${existing}`);
    else pairs.set(pair, key);
  }

  const numberOwners = new Map<string, string>();
  for (const [key, entry] of loops) {
    if (!LOOP_KEY.test(key)) {
      issues.push(`invalid loop key ${JSON.stringify(key)}`);
      continue;
    }
    const parts = key.split(">");
    if (new Set(parts).size !== parts.length) issues.push(`loop ${key} repeats a variable`);
    else if (canonicalKey(parts) !== key) issues.push(`loop key ${key} is not canonical`);
    const numbers = isRecord(entry.numbers) ? entry.numbers : {};
    for (const type of ["R", "B"] as const) {
      const number = numbers[type];
      if (typeof number !== "number") continue;
      const next = nextNumber[type];
      if (next !== undefined && number >= next) {
        issues.push(`loop ${key} number ${type}${number} is not below its counter`);
      }
      const label = `${type}${number}`;
      const owner = numberOwners.get(label);
      if (owner) issues.push(`duplicate loop number ${label} (${owner}, ${key})`);
      else numberOwners.set(label, key);
    }
    if (entry.name !== undefined) {
      const problem = nameProblem(entry.name, `loop ${key} name`);
      if (problem) issues.push(problem);
    }
  }

  return issues;
}
