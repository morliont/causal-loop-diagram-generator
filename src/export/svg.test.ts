import { describe, expect, it } from "vitest";
import { applyBatch } from "@/commands/apply";
import { createEmptyDiagram } from "@/model/diagram";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { FIXED_ID } from "@/test/fixtures";
import { pngScale } from "./download";
import { diagramSvg, exportFileName } from "./svg";

const sample = buildSampleDiagram();

describe("diagramSvg", () => {
  it("draws every box, link, sign and loop marker, with the title", () => {
    const { svg, width, height } = diagramSvg(sample);
    const count = (pattern: RegExp) => svg.match(pattern)?.length ?? 0;
    const links = Object.keys(sample.links).length;
    expect(count(/marker-end="url\(#arrow\)"/g)).toBe(links);
    expect(count(/>[+−]<\/text>/g)).toBe(links);
    expect(svg).toContain(">Support overload</text>");
    for (const v of Object.values(sample.variables)) expect(svg).toContain(v.name);
    expect(svg).toMatch(/>R1 [⟳⟲]<\/text>/);
    expect(width).toBeGreaterThan(300);
    expect(height).toBeGreaterThan(300);
  });

  it("draws two ticks per delayed link", () => {
    const delayed = Object.values(sample.links).filter((l) => l.delay).length;
    const ticks = diagramSvg(sample).svg.match(/stroke-width="1.8"/g)?.length ?? 0;
    expect(ticks).toBe(2 * delayed);
  });

  it("keeps everything inside the picture", () => {
    const { svg, width, height } = diagramSvg(sample);
    const [, tx, ty] = svg.match(/translate\(([-\d.]+) ([-\d.]+)\)/)!.map(Number);
    const drawing = svg.slice(svg.indexOf("<g transform"));
    const numbers = (attr: string) =>
      [...drawing.matchAll(new RegExp(` ${attr}="([-\\d.]+)"`, "g"))].map((m) => Number(m[1]));
    const xs = [...numbers("x"), ...numbers("x1"), ...numbers("x2")].map((x) => x + tx!);
    const ys = [...numbers("y"), ...numbers("y1"), ...numbers("y2")].map((y) => y + ty!);
    // Arc end points too.
    for (const m of drawing.matchAll(/[MA] [^"]*?([-\d.]+) ([-\d.]+)(?=" |$| [MA])/g)) {
      xs.push(Number(m[1]) + tx!);
      ys.push(Number(m[2]) + ty!);
    }
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThanOrEqual(width);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ys)).toBeLessThanOrEqual(height);
  });

  it("makes room for a long title", () => {
    const long = applyBatch(sample, [{ op: "setTitle", title: "W".repeat(80) }], {
      source: "user",
      now: sample.updatedAt,
    }).diagram;
    expect(diagramSvg(long).width).toBeGreaterThanOrEqual(80 * 13);
  });

  it("escapes names, so any text stays valid SVG", () => {
    const d = applyBatch(
      createEmptyDiagram({ id: FIXED_ID, now: sample.updatedAt }),
      [
        { op: "setTitle", title: `Cats & "dogs" <3` },
        { op: "addVariable", name: "R&D <spend>" },
      ],
      { source: "user", now: sample.updatedAt },
    ).diagram;
    const { svg } = diagramSvg(d);
    expect(svg).toContain("Cats &amp; &quot;dogs&quot; &lt;3");
    expect(svg).toContain("R&amp;D &lt;spend&gt;");
    expect(svg).not.toContain("<spend>");
  });

  it("is the same every time", () => {
    expect(diagramSvg(sample).svg).toBe(diagramSvg(sample).svg);
  });

  it("draws an empty diagram as just its title", () => {
    const { svg, width } = diagramSvg(createEmptyDiagram({ id: FIXED_ID, now: sample.updatedAt }));
    expect(svg).toContain(">Untitled diagram</text>");
    expect(width).toBeGreaterThan(100);
  });
});

describe("exportFileName", () => {
  it("makes a safe, readable file name", () => {
    expect(exportFileName("Support overload", "png")).toBe("support-overload.png");
    expect(exportFileName("Café: R&D / Q3!", "svg")).toBe("cafe-r-d-q3.svg");
    expect(exportFileName("???", "png")).toBe("diagram.png");
  });
});

describe("pngScale", () => {
  it("is 2 for normal diagrams and smaller for huge ones, within canvas limits", () => {
    expect(pngScale(1000, 800)).toBe(2);
    const scale = pngScale(4000, 3000);
    expect(scale).toBeLessThan(2);
    expect(4000 * 3000 * scale * scale).toBeLessThanOrEqual(16_000_000);
    expect(pngScale(20_000, 300) * 20_000).toBeLessThanOrEqual(16_384);
  });
});
