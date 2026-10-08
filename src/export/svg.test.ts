import { describe, expect, it } from "vitest";
import { applyBatch } from "@/commands/apply";
import { createEmptyDiagram } from "@/model/diagram";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { FIXED_ID } from "@/test/fixtures";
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
    const xs = [...svg.matchAll(/ x="([-\d.]+)"/g)].map((m) => Number(m[1]) + tx!);
    const ys = [...svg.matchAll(/ y="([-\d.]+)"/g)].map((m) => Number(m[1]) + ty!);
    // The background and title are drawn before the shift; everything else after it.
    expect(Math.min(...xs.slice(2))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThanOrEqual(width + tx!);
    expect(Math.min(...ys.slice(2))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ys.slice(2))).toBeLessThanOrEqual(height);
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
