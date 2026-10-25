import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Next answers OPTIONS and HEAD itself; this keeps those from being cached too.
  async headers() {
    return [
      { source: "/api/shared/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
    ];
  },
};

export default nextConfig;
