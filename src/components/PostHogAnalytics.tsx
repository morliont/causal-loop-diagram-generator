"use client";

import { usePathname } from "next/navigation";
import posthog from "posthog-js";
import { useEffect, useRef } from "react";
import { POSTHOG_HOST, POSTHOG_KEY } from "@/analytics/config";
import { redactAnalyticsProperties } from "@/analytics/redact";

let started = false;

/**
 * Cookie-less product analytics: one $pageview per route, manual events only, no session
 * recording. Persistence is localStorage-only, so the one thing stored is an opaque random
 * PostHog id that makes a returning browser the same anonymous person (no cookies, no consent
 * banner, no profile properties: person_profiles stays "never"). UTM parameters still ride
 * along on each pageview.
 */
export function PostHogAnalytics() {
  const pathname = usePathname();
  const lastPath = useRef<string | null>(null);

  useEffect(() => {
    if (!POSTHOG_KEY) return;
    if (!started) {
      posthog.init(POSTHOG_KEY, {
        api_host: POSTHOG_HOST,
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: false,
        capture_dead_clicks: false,
        capture_exceptions: false,
        capture_heatmaps: false,
        capture_performance: false,
        disable_session_recording: true,
        disable_external_dependency_loading: true,
        persistence: "localStorage",
        person_profiles: "never",
        before_send: (event) =>
          event
            ? { ...event, properties: redactAnalyticsProperties(event.properties ?? {}) }
            : event,
      });
      started = true;
    }
    // StrictMode runs effects twice in development; capture each route once.
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    posthog.capture("$pageview");
  }, [pathname]);

  return null;
}
