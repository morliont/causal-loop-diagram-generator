/**
 * Reads an own property of a record keyed by untrusted strings. Plain indexing would
 * also find inherited members such as "__proto__", "constructor" or "toString".
 */
export function getOwn<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}
