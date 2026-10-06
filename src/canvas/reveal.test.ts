import { describe, expect, it } from "vitest";
import { revealViewport } from "./reveal";

const canvas = { width: 1000, height: 600 };
const reserved = 340; // the inspector panel on the right

describe("revealViewport", () => {
  it("leaves the view alone when the boxes are already in the free area", () => {
    const view = { x: 0, y: 0, zoom: 1 };
    const bounds = { x: 100, y: 100, width: 300, height: 200 };
    expect(revealViewport(bounds, view, canvas, reserved, 0.2)).toBeNull();
  });

  it("pans boxes hidden under the panel into the free area, keeping the zoom if they fit", () => {
    const view = { x: 0, y: 0, zoom: 1 };
    const bounds = { x: 600, y: 100, width: 300, height: 200 };
    const next = revealViewport(bounds, view, canvas, reserved, 0.2)!;
    expect(next.zoom).toBe(1);
    // Centred in the free area: 0..660 wide, 0..600 high.
    expect(next.x + (600 + 150) * next.zoom).toBeCloseTo(330);
    expect(next.y + (100 + 100) * next.zoom).toBeCloseTo(300);
  });

  it("zooms out when the boxes do not fit, never zooming in", () => {
    const view = { x: 0, y: 0, zoom: 1 };
    const bounds = { x: 0, y: 0, width: 1200, height: 300 };
    const next = revealViewport(bounds, view, canvas, reserved, 0.2)!;
    expect(next.zoom).toBeLessThan(1);
    expect(next.x).toBeGreaterThanOrEqual(0);
    expect(next.x + 1200 * next.zoom).toBeLessThanOrEqual(660);
  });

  it("does nothing when there is no free area", () => {
    const view = { x: 0, y: 0, zoom: 1 };
    const bounds = { x: 900, y: 0, width: 50, height: 50 };
    expect(revealViewport(bounds, view, { width: 300, height: 600 }, reserved, 0.2)).toBeNull();
  });

  it("zooms out when the height is the limit", () => {
    const next = revealViewport(
      { x: 0, y: 0, width: 100, height: 1200 },
      { x: 0, y: 0, zoom: 1 },
      canvas,
      reserved,
      0.2,
    )!;
    expect(next.y + 1200 * next.zoom).toBeLessThanOrEqual(600);
  });

  it("never zooms below the minimum zoom", () => {
    const next = revealViewport(
      { x: -5000, y: 0, width: 10000, height: 300 },
      { x: 0, y: 0, zoom: 0.3 },
      canvas,
      reserved,
      0.2,
    )!;
    expect(next.zoom).toBe(0.2);
    expect(next.x + (-5000 + 5000) * next.zoom).toBeCloseTo(330); // centre in the free area
  });
});
