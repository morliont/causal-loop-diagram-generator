/**
 * PostHog project credentials. The project token is an ingestion key: it can only write
 * events and is public by design (PostHog ships it in page source), so it is safe to commit.
 * The env-var names match PostHog's own snippet; env values win when they are set.
 */
export const POSTHOG_KEY =
  process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN ||
  "phc_pHUPe64PdSY8nWDTWGT8evrarfwyNyamHJWuToSxQmcj";

/** EU cloud ingestion API (events, config). The web console lives at eu.posthog.com. */
export const POSTHOG_HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://eu.i.posthog.com";
