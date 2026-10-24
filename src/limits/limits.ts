export type LimitKind = "diagramWrite" | "dailyCreate" | "siteIp" | "site404";

/** Rate limits and fuses (spec §9.1). `allow` counts the call and says whether it may go ahead. */
export interface Limits {
  allow(kind: LimitKind, key: string): Promise<boolean>;
}

export const allowAll: Limits = { allow: async () => true };
