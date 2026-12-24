import { PRODUCTION_ORIGIN, SITE_DESCRIPTION } from "./site-metadata";

/**
 * The site's machine-readable surfaces: robots.txt, sitemap.xml, llms.txt and the
 * SoftwareApplication structured data. They all name the canonical production origin, so a
 * preview deploy never advertises itself as the site.
 */

/**
 * The routes a crawler should index. `/d/{id}` share pages are deliberately absent: their ids
 * expire 90 days after last use, so they are documents, not stable landing pages.
 */
export const SITEMAP_PATHS = ["/", "/connect", "/privacy"] as const;

/** Absolute https URLs for the sitemap, in the order SITEMAP_PATHS lists them. */
export function sitemapUrls(): string[] {
  return SITEMAP_PATHS.map((path) => `${PRODUCTION_ORIGIN}${path}`);
}

/** /llms.txt: what the site is and how a model reaches it, in the llms.txt convention. */
export const LLMS_TXT = `# Loops

> Loops draws causal loop diagrams in chat: describe a recurring problem in one sentence
> and the MCP server turns it into a causal loop diagram (CLD) with named loops, signed
> links and delay marks, then hands back a shared link you can open, edit by hand, and
> re-read from chat. Free, no account, stateless server. AGPL-3.0.

Remote MCP server hosted at ${PRODUCTION_ORIGIN} (streamable HTTP).

## Tools

- create_diagram: build a first draft from a title, optional one-sentence context and a batch of commands (add/update variables, links and loops); returns the diagram and an "Open and edit" link.
- edit_diagram: apply a batch of commands to an existing diagram (by id or shared link); returns the updated diagram and what changed.
- get_diagram: read the latest version of a diagram by id or shared link, including the computed reinforce (R) / balance (B) loop types.

## Links

- [Loops — live site](${PRODUCTION_ORIGIN}): every diagram is a shared link of the form .../d/{id}.
- [MCP endpoint](${PRODUCTION_ORIGIN}/mcp): streamable HTTP; paste into Claude connectors or any MCP client.
- [Connect instructions](${PRODUCTION_ORIGIN}/connect): per-client setup (Claude web/desktop, Claude Code, Claude Desktop).
- [GitHub repository](https://github.com/morliont/causal-loop-diagram-generator): public source, AGPL-3.0.
- Official MCP Registry id: io.github.morliont/loops
`;

/**
 * The / page's schema.org SoftwareApplication. The description copies the page's own meta
 * description rather than inventing copy.
 */
export const SOFTWARE_APPLICATION_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Loops",
  url: PRODUCTION_ORIGIN,
  description: SITE_DESCRIPTION,
  applicationCategory: "DeveloperApplication",
  operatingSystem: "Web",
  isAccessibleForFree: true,
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  license: "https://www.gnu.org/licenses/agpl-3.0.html",
  author: { "@type": "Person", name: "Thijs Morlion", url: "https://thijsmorlion.com" },
  sameAs: ["https://github.com/morliont/causal-loop-diagram-generator"],
} as const;

/**
 * A JSON-LD payload for a <script> tag. `<` is escaped (Next's JSON-LD guide) so a value can
 * never close the script element early.
 */
export function jsonLdPayload(payload: object): string {
  return JSON.stringify(payload).replace(/</g, "\\u003c");
}
