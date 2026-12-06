/**
 * Share links carry their secret in the path: /d/<id>. Analytics must never see that id,
 * so both Vercel Analytics and PostHog send a redacted URL.
 */
export function redactUrl(url: string): string {
  const u = new URL(url);
  const path = u.pathname.replace(/^\/d\/[^/]+/, "/d/[id]");
  return `${u.origin}${path}`;
}

/** PostHog derives these for every event; sanitize them here so no route leaks a share id. */
const URL_PROPERTIES = [
  "$current_url",
  "$initial_current_url",
  "$session_entry_url",
  "$referrer",
  "$initial_referrer",
  "$session_entry_referrer",
  "$pathname",
  "$session_entry_pathname",
];

export function redactAnalyticsProperties<P extends Record<string, unknown>>(properties: P): P {
  for (const key of URL_PROPERTIES) {
    const value = properties[key];
    if (typeof value !== "string") continue;
    (properties as Record<string, unknown>)[key] = redactValue(key, value);
  }
  return properties;
}

function redactValue(key: string, value: string): string {
  if (key.endsWith("pathname")) return value.replace(/^\/d\/[^/]+/, "/d/[id]");
  try {
    return redactUrl(value);
  } catch {
    // "$direct" and other non-URL referrers carry no id; leave them alone.
    return value;
  }
}
