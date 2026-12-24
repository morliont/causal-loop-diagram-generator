import { describe, expect, it } from "vitest";
import { GET as llmsTxt } from "./llms.txt/route";
import {
  jsonLdPayload,
  LLMS_TXT,
  SOFTWARE_APPLICATION_JSON_LD,
  sitemapUrls,
} from "./discoverability";
import robots from "./robots";
import { FOOTER_CTA, GLAMA_URL, PRODUCTION_ORIGIN, SITE_DESCRIPTION } from "./site-metadata";
import sitemap from "./sitemap";

describe("discoverability", () => {
  it("robots.txt allows everything and points at the sitemap", () => {
    const meta = robots();
    expect(meta.rules).toEqual({ userAgent: "*", allow: "/" });
    expect(meta.sitemap).toBe("https://loops.thijsmorlion.com/sitemap.xml");
  });

  it("sitemap lists exactly the three stable pages, and no share links", () => {
    const entries = sitemap();
    expect(entries.map((entry) => entry.url)).toEqual([
      "https://loops.thijsmorlion.com/",
      "https://loops.thijsmorlion.com/connect",
      "https://loops.thijsmorlion.com/privacy",
    ]);
    expect(sitemapUrls()).toHaveLength(3);
    for (const { url } of entries) {
      expect(url.startsWith("https://")).toBe(true);
      expect(url).not.toContain("/d/");
    }
  });

  it("llms.txt is plain text naming the tools and the entry points", async () => {
    const res = llmsTxt();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    const body = await res.text();
    for (const tool of ["create_diagram", "edit_diagram", "get_diagram"]) {
      expect(body).toContain(tool);
    }
    for (const link of [
      "https://loops.thijsmorlion.com/mcp",
      "https://loops.thijsmorlion.com/connect",
      "https://github.com/morliont/causal-loop-diagram-generator",
      "io.github.morliont/loops",
    ]) {
      expect(body).toContain(link);
    }
    expect(body).toBe(LLMS_TXT);
  });

  it("the / page carries one SoftwareApplication block that parses as JSON", () => {
    const payload = jsonLdPayload(SOFTWARE_APPLICATION_JSON_LD);
    const parsed = JSON.parse(payload) as Record<string, unknown>;
    expect(parsed["@context"]).toBe("https://schema.org");
    expect(parsed["@type"]).toBe("SoftwareApplication");
    expect(parsed.name).toBe("Loops");
    expect(parsed.url).toBe(PRODUCTION_ORIGIN);
    // The description is the page's own meta description, not new copy.
    expect(parsed.description).toBe(SITE_DESCRIPTION);
    expect(parsed.isAccessibleForFree).toBe(true);
    expect(parsed.offers).toEqual({ "@type": "Offer", price: "0", priceCurrency: "USD" });
  });

  it("escapes the payload so a value cannot close the script element", () => {
    expect(jsonLdPayload({ text: "</script>" })).not.toContain("</script>");
  });

  it("the footer CTA points at the tool and leaves the Glama link alone", () => {
    expect(FOOTER_CTA).toEqual({
      href: "https://loops.thijsmorlion.com/",
      label: "Made with Loops — make your own",
    });
    expect(GLAMA_URL).toBe("https://glama.ai/mcp/connectors/io.github.morliont/loops");
  });
});
