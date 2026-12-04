import type { Metadata } from "next";
import { absoluteUrl, SITE_DESCRIPTION, SITE_NAME } from "@/app/site-metadata";
import type { Diagram } from "@/model/schema";

/** Link previews cut the description off; this keeps the sentence complete at a glance. */
const MAX_DESCRIPTION = 200;
/** Enough loop names to be useful without turning the preview into a list. */
const MAX_LOOP_NAMES = 3;

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

/**
 * A short plain summary of what the page shows: how many variables and links it has, and
 * the names its loops already carry. Only facts visible in the diagram; `context` is not
 * shown on the page, so it never appears here either.
 */
export function diagramSummary(diagram: Diagram): string {
  const variables = Object.keys(diagram.variables).length;
  const links = Object.keys(diagram.links).length;
  const loops = Object.values(diagram.loops);
  const parts = [plural(variables, "variable", "variables"), plural(links, "link", "links")];
  if (loops.length > 0) parts.push(plural(loops.length, "loop", "loops"));
  const counts = `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
  const base = `A causal loop diagram with ${counts}`;

  const names = loops
    .map((loop) => loop.name)
    .filter((name): name is string => name !== undefined && name.length > 0);
  if (names.length === 0) return `${base}.`;
  const shown = names.slice(0, MAX_LOOP_NAMES).join(", ");
  const more = names.length > MAX_LOOP_NAMES ? `, +${names.length - MAX_LOOP_NAMES} more` : "";
  return truncate(`${base}: ${shown}${more}.`, MAX_DESCRIPTION);
}

/** Page-specific preview tags for a shared diagram, from the data the page renders. */
export function sharedDiagramMetadata(id: string, diagram: Diagram): Metadata {
  const title = diagram.title;
  const description = diagramSummary(diagram);
  const url = absoluteUrl(`/d/${encodeURIComponent(id)}`);
  return {
    title: `${title} · ${SITE_NAME}`,
    description,
    alternates: { canonical: url },
    openGraph: { type: "website", siteName: SITE_NAME, title, description, url },
    twitter: { card: "summary", title, description },
  };
}

/**
 * A link to a diagram that is gone (or not yet readable) keeps the site defaults: the
 * page has no title or diagram data to show, so the preview must not claim one.
 */
export function unavailableSharedMetadata(id: string): Metadata {
  const url = absoluteUrl(`/d/${encodeURIComponent(id)}`);
  return {
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      title: SITE_NAME,
      description: SITE_DESCRIPTION,
      url,
    },
    twitter: { card: "summary", title: SITE_NAME, description: SITE_DESCRIPTION },
  };
}
