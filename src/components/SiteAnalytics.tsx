"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";
import { redactUrl } from "@/analytics/redact";

/** Vercel Web Analytics: page views only, no cookies, no diagram ids. */
export function SiteAnalytics() {
  return (
    <Analytics beforeSend={(event: BeforeSendEvent) => ({ ...event, url: redactUrl(event.url) })} />
  );
}
