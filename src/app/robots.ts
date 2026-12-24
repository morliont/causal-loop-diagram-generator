import type { MetadataRoute } from "next";
import { PRODUCTION_ORIGIN } from "./site-metadata";

/**
 * Everything is public; the sitemap line is what crawlers actually need. The origin is the
 * canonical production one, so a preview deploy's robots.txt still points at the live site.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: `${PRODUCTION_ORIGIN}/sitemap.xml`,
  };
}
