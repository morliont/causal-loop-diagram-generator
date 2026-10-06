import { idNumber } from "@/model/ids";

/** Loop key: the variable ids rotated to start at the lowest numeric id, joined with ">". */
export function canonicalKey(variables: readonly string[]): string {
  if (variables.length === 0) throw new Error("A loop needs at least one variable");
  let start = 0;
  variables.forEach((id, i) => {
    if (idNumber(id) < idNumber(variables[start]!)) start = i;
  });
  return [...variables.slice(start), ...variables.slice(0, start)].join(">");
}
