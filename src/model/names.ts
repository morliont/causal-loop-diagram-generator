/** Canonical form for storing a name: NFC, trimmed, single spaces. */
export function normalizeName(name: string): string {
  return name.normalize("NFC").trim().replace(/\s+/g, " ");
}

/** Key for uniqueness checks: normalised and case-insensitive. */
export function nameKey(name: string): string {
  return normalizeName(name).toLowerCase();
}
