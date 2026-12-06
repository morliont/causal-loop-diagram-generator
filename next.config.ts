import type { NextConfig } from "next";

// Next's own inline scripts need 'unsafe-inline' without nonces; the feedback form comes
// from Tally, events go to PostHog's EU ingestion host. Development is left out: the dev
// server needs eval.
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://tally.so",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' https://tally.so https://eu.i.posthog.com https://eu-assets.i.posthog.com https://eu.posthog.com",
  "frame-src https://tally.so",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Only the origin leaves the site, never a /d/<id> path.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Content-Security-Policy", value: csp }]
    : []),
];

const nextConfig: NextConfig = {
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Next answers OPTIONS and HEAD itself; this keeps those from being cached too.
      { source: "/api/shared/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
    ];
  },
};

export default nextConfig;
