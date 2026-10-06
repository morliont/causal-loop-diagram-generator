export const VAR_ID = /^v[1-9]\d*$/;
export const LINK_ID = /^l[1-9]\d*$/;
export const TEMP_ID = /^t[1-9]\d*$/;
export const LOOP_LABEL = /^[RB][1-9]\d*$/;
/** A loop key: two or more variable ids joined with ">". */
export const LOOP_KEY = /^v[1-9]\d*(>v[1-9]\d*)+$/;
/** A variable reference in a command: a variable id or a temp id. */
export const VARIABLE_REF = /^[vt][1-9]\d*$/;

/** The numeric part of an id such as "v12" or "l3". */
export function idNumber(id: string): number {
  const n = Number(id.slice(1));
  if (!Number.isInteger(n) || n < 1) throw new Error(`Not a numbered id: ${id}`);
  return n;
}

/** Sort comparator: numeric order, so "v2" comes before "v10". */
export function compareIds(a: string, b: string): number {
  return idNumber(a) - idNumber(b);
}
