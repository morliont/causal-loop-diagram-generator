import { CAPS } from "./caps";
import { idNumber } from "./ids";
import { nameKey } from "./names";
import type { Diagram } from "./schema";

/** Cross-field rules a diagram must satisfy. Returns one message per problem. */
export function checkInvariants(d: Diagram): string[] {
  const issues: string[] = [];
  const variables = Object.entries(d.variables);
  const links = Object.entries(d.links);

  if (variables.length > CAPS.variables) {
    issues.push(`too many variables (${variables.length} > ${CAPS.variables})`);
  }
  if (links.length > CAPS.links) {
    issues.push(`too many links (${links.length} > ${CAPS.links})`);
  }

  const owners = new Map<string, string>();
  for (const [key, variable] of variables) {
    if (key !== variable.id) issues.push(`variable key ${key} does not match id ${variable.id}`);
    if (idNumber(variable.id) >= d.counters.nextVariable) {
      issues.push(`variable ${variable.id} is not below its counter`);
    }
    const owner = owners.get(nameKey(variable.name));
    if (owner) issues.push(`duplicate name "${variable.name}" (${owner}, ${variable.id})`);
    else owners.set(nameKey(variable.name), variable.id);
  }

  const pairs = new Map<string, string>();
  for (const [key, link] of links) {
    if (key !== link.id) issues.push(`link key ${key} does not match id ${link.id}`);
    if (idNumber(link.id) >= d.counters.nextLink) {
      issues.push(`link ${link.id} is not below its counter`);
    }
    if (!d.variables[link.from] || !d.variables[link.to]) {
      issues.push(`link ${link.id} references a missing variable`);
    }
    if (link.from === link.to) issues.push(`link ${link.id} links to itself`);
    const pair = `${link.from}>${link.to}`;
    const existing = pairs.get(pair);
    if (existing) issues.push(`link ${link.id} duplicates ${existing}`);
    else pairs.set(pair, link.id);
  }

  return issues;
}
