import type { MetadataRoute } from "next";
import { sitemapUrls } from "./discoverability";

/** The stable landing pages only — see SITEMAP_PATHS for why /d/{id} is not listed. */
export default function sitemap(): MetadataRoute.Sitemap {
  return sitemapUrls().map((url) => ({ url }));
}
