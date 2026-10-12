import { describe, expect, it } from "vitest";
import { applyBatch } from "@/commands/apply";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { DELAY_NOTE, hoverCard, placeCard } from "./hover";
import { analyseView } from "./view";

const d = buildSampleDiagram();
const loops = analyseView(d).loops;

describe("hoverCard", () => {
  it("shows a variable's name and description", () => {
    expect(hoverCard(d, loops, { kind: "variable", id: "v4" })).toEqual({
      title: "Customer satisfaction",
      text: "How happy customers are with the product and the service",
    });
  });

  it("shows nothing for a short name without a description, but the full name if it was cut", () => {
    const bare = applyBatch(d, [{ op: "updateVariable", variable: "v5", description: "" }], {
      source: "user",
      now: d.updatedAt,
    }).diagram;
    expect(hoverCard(bare, loops, { kind: "variable", id: "v5" })).toBeNull();
    // Five 15-letter words need five lines; boxes show three, so the name is cut.
    const long = [
      "Subscriptions",
      "cancellations",
      "notifications",
      "registrations",
      "confirmations",
    ]
      .map((w) => w.padEnd(15, "s"))
      .join(" ");
    const cut = applyBatch(bare, [{ op: "updateVariable", variable: "v5", name: long }], {
      source: "user",
      now: d.updatedAt,
    }).diagram;
    expect(hoverCard(cut, loops, { kind: "variable", id: "v5" })).toEqual({ title: long });
  });

  it("shows a link's direction in words and its explanation", () => {
    const link = Object.values(d.links).find((l) => l.from === "v4" && l.to === "v5")!;
    expect(hoverCard(d, loops, { kind: "link", id: link.id })).toEqual({
      title: "Customer satisfaction → Churn",
      reading:
        "Opposite direction: when Customer satisfaction rises, Churn falls; when it falls, Churn rises.",
      text: "Unhappy customers look for alternatives and cancel.",
    });
  });

  it("explains the delay mark in one line, and only on a delayed link", () => {
    const delayed = Object.values(d.links).find((l) => l.delay)!;
    expect(hoverCard(d, loops, { kind: "delay", id: delayed.id })).toEqual({ text: DELAY_NOTE });
    const plain = Object.values(d.links).find((l) => !l.delay)!;
    expect(hoverCard(d, loops, { kind: "delay", id: plain.id })).toBeNull();
  });

  it("shows a loop's label, name, type and story", () => {
    const loop = loops.find((l) => l.name === "Burnout spiral")!;
    expect(hoverCard(d, loops, { kind: "loop", id: loop.key })).toEqual({
      title: "R1 Burnout spiral",
      reading: "Reinforcing loop",
      text: "Long waits stress agents until some quit; fewer experienced agents make the waits even longer.",
    });
  });

  it("does not treat a long word split over lines as a cut name", () => {
    const word = "Antidisestablishmentarianisms"; // longer than one line, but fits in three
    const renamed = applyBatch(
      d,
      [{ op: "updateVariable", variable: "v5", name: word, description: "" }],
      { source: "user", now: d.updatedAt },
    ).diagram;
    expect(hoverCard(renamed, loops, { kind: "variable", id: "v5" })).toBeNull();
  });

  it("returns null for elements that no longer exist", () => {
    expect(hoverCard(d, loops, { kind: "variable", id: "v99" })).toBeNull();
    expect(hoverCard(d, loops, { kind: "link", id: "l99" })).toBeNull();
    expect(hoverCard(d, loops, { kind: "loop", id: "v1>v99" })).toBeNull();
  });
});

describe("placeCard limits", () => {
  it("never runs past the top or bottom edge", () => {
    const container = { width: 1000, height: 300 };
    const low = placeCard({ x: 400, y: 200, width: 200, height: 50 }, container);
    expect(low.above).toBe(true);
    expect(low.y - low.maxHeight).toBeGreaterThanOrEqual(8);
    const high = placeCard({ x: 400, y: 20, width: 200, height: 50 }, container);
    expect(high.above).toBe(false);
    expect(high.y + high.maxHeight).toBeLessThanOrEqual(292);
  });
});

describe("placeCard", () => {
  const container = { width: 1000, height: 700 };

  it("goes below the element, centred", () => {
    expect(placeCard({ x: 400, y: 100, width: 200, height: 50 }, container)).toEqual({
      x: 500,
      y: 158,
      above: false,
      maxHeight: 534,
    });
  });

  it("goes above when there is no room below", () => {
    expect(placeCard({ x: 400, y: 600, width: 200, height: 50 }, container)).toEqual({
      x: 500,
      y: 592,
      above: true,
      maxHeight: 584,
    });
  });

  it("stays inside the container horizontally", () => {
    expect(placeCard({ x: -50, y: 100, width: 40, height: 40 }, container).x).toBe(156);
    expect(placeCard({ x: 990, y: 100, width: 40, height: 40 }, container).x).toBe(844);
  });
});
