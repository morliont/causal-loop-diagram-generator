import type { Metadata } from "next";
import { publicOrigin } from "@/shared/server";

/** The site's name, as it appears in previews and search results. */
export const SITE_NAME = "Causal Loop Diagram Generator";
/** One line about the product; used wherever a page gives nothing more specific. */
export const SITE_DESCRIPTION = "Turn what you observe into causal loop diagrams.";
/** The Glama connector listing; the awesome-remote-mcp-servers PR waits on a link to it. */
export const GLAMA_URL = "https://glama.ai/mcp/connectors/io.github.morliont/loops";

/** The site-wide preview defaults, repeated on pages that set their own openGraph. */
export const SITE_OPEN_GRAPH: NonNullable<Metadata["openGraph"]> = {
  type: "website",
  siteName: SITE_NAME,
  title: SITE_NAME,
  description: SITE_DESCRIPTION,
};

export const SITE_TWITTER: NonNullable<Metadata["twitter"]> = {
  card: "summary",
  title: SITE_NAME,
  description: SITE_DESCRIPTION,
};

/**
 * An absolute URL when the public origin is configured, otherwise root-relative;
 * Next resolves the latter against the root layout's metadataBase.
 */
export function absoluteUrl(path: string): string {
  const origin = publicOrigin();
  return origin ? `${origin}${path}` : path;
}

/** Metadata for a page with its own title and description. */
export function pageMetadata(opts: { title: string; description: string; path: string }): Metadata {
  const { title, description, path } = opts;
  const url = absoluteUrl(path);
  return {
    title: `${title} · ${SITE_NAME}`,
    description,
    alternates: { canonical: url },
    openGraph: { ...SITE_OPEN_GRAPH, title, description, url },
    twitter: { card: "summary", title, description },
  };
}
