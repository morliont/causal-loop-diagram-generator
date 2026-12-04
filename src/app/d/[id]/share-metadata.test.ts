import { describe, expect, it, vi } from "vitest";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { createEmptyDiagram } from "@/model/diagram";
import { diagramSummary, sharedDiagramMetadata, unavailableSharedMetadata } from "./share-metadata";

const SAMPLE = buildSampleDiagram();

describe("diagramSummary", () => {
  it("counts variables, links and loops, and names the loops", () => {
    expect(diagramSummary(SAMPLE)).toBe(
      "A causal loop diagram with 9 variables, 11 links and 3 loops: Customers walk away, " +
        "Burnout spiral, Hiring relief.",
    );
  });

  it("leaves the loop clause out when there are no loops", () => {
    const empty = createEmptyDiagram({ id: "d1", now: "2026-10-24T10:00:00.000Z" });
    expect(diagramSummary(empty)).toBe("A causal loop diagram with 0 variables and 0 links.");
  });

  it("uses singulars for one variable and one link", () => {
    const diagram = {
      ...SAMPLE,
      variables: { v1: SAMPLE.variables.v1! },
      links: { l1: SAMPLE.links.l1! },
      loops: {},
    };
    expect(diagramSummary(diagram)).toBe("A causal loop diagram with 1 variable and 1 link.");
  });

  it("caps the named loops and says how many more there are", () => {
    const diagram = {
      ...SAMPLE,
      loops: {
        ...SAMPLE.loops,
        extra: { numbers: { R: 4 }, name: "Late fix" },
      },
    };
    expect(diagramSummary(diagram)).toContain("+1 more");
  });
});

describe("shared page metadata", () => {
  it("uses the diagram title and summary, with a canonical URL and summary card", () => {
    vi.stubEnv("PUBLIC_BASE_URL", "https://loops.example.com");
    const metadata = sharedDiagramMetadata("Vbee-PlnpTxB78-EvwwUdw", SAMPLE);
    const og = metadata.openGraph as { title?: string; description?: string; url?: string };
    const twitter = metadata.twitter as { card?: string; title?: string };
    expect(metadata.title).toBe("Support overload · Causal Loop Diagram Generator");
    expect(metadata.description).toBe(diagramSummary(SAMPLE));
    expect(metadata.alternates?.canonical).toBe(
      "https://loops.example.com/d/Vbee-PlnpTxB78-EvwwUdw",
    );
    expect(og.title).toBe("Support overload");
    expect(og.description).toBe(diagramSummary(SAMPLE));
    expect(og.url).toBe("https://loops.example.com/d/Vbee-PlnpTxB78-EvwwUdw");
    expect(twitter.card).toBe("summary");
    expect(twitter.title).toBe("Support overload");
    expect(metadata.openGraph?.siteName).toBe("Causal Loop Diagram Generator");
    vi.unstubAllEnvs();
  });

  it("keeps the site defaults for a diagram that is gone", () => {
    vi.stubEnv("PUBLIC_BASE_URL", "https://loops.example.com");
    const metadata = unavailableSharedMetadata("Vbee-PlnpTxB78-EvwwUdw");
    expect(metadata.title).toBe("Causal Loop Diagram Generator");
    expect(metadata.description).toBe("Turn what you observe into causal loop diagrams.");
    expect(metadata.openGraph?.title).toBe("Causal Loop Diagram Generator");
    expect(metadata.alternates?.canonical).toBe(
      "https://loops.example.com/d/Vbee-PlnpTxB78-EvwwUdw",
    );
    vi.unstubAllEnvs();
  });
});
