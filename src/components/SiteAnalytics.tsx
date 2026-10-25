"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";

/**
 * The URL as analytics may see it: a share link is a secret, so its id is replaced, and the
 * query and hash are dropped.
 */
export function redactUrl(url: string): string {
  const u = new URL(url);
  const path = u.pathname.replace(/^\/d\/[^/]+/, "/d/[id]");
  return `${u.origin}${path}`;
}

/** Vercel Web Analytics: page views only, no cookies, no diagram ids. */
export function SiteAnalytics() {
  return (
    <Analytics beforeSend={(event: BeforeSendEvent) => ({ ...event, url: redactUrl(event.url) })} />
  );
}
