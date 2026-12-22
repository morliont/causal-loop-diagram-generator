import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Only the origin leaves the site, never a /d/<id> path.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  // The content-security-policy deliberately is not here: it needs a fresh nonce per
  // request, so it is built in src/proxy.ts from src/shared/contentSecurityPolicy.ts.
  // Next answers pages with "X-Powered-By: Next.js" unless asked not to (security-scan
  // finding: "Server leaks info via 'X-Powered-By' HTTP header").
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Next answers OPTIONS and HEAD itself; this keeps those from being cached too.
      { source: "/api/shared/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
    ];
  },
};

export default nextConfig;
