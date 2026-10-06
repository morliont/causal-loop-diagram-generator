import { describe, expect, it } from "vitest";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { BADGE_LIFT, walkBadges } from "./badges";
import { loopWalk } from "./inspect";
import { analyseView, buildView } from "./view";

describe("walkBadges", () => {
  const d = buildSampleDiagram();
  const view = buildView(d);
  const loop = analyseView(d).loops.find((l) => l.name === "Customers walk away")!;
  const badges = walkBadges(loopWalk(d, loop), view.variables);
  const rect = (id: string) => view.variables.find((v) => v.id === id)!.rect;

  it("numbers each step just above the top-right corner of its box", () => {
    expect(badges.slice(0, 5).map((b) => b.text)).toEqual(["1 ↑", "2 ↑", "3 ↑", "4 ↓", "5 ↑"]);
    const first = rect("v1");
    expect(badges[0]).toMatchObject({
      id: "v1",
      at: { x: first.x + first.width, y: first.y - BADGE_LIFT },
    });
  });

  it("adds a 'back' badge below the start's bottom-right corner with the returning direction", () => {
    const start = rect("v1");
    expect(badges.at(-1)).toEqual({
      id: "v1",
      kind: "return",
      text: "back ↓",
      at: { x: start.x + start.width, y: start.y + start.height + BADGE_LIFT },
    });
  });
});
