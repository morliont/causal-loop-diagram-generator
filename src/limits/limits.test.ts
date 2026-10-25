import { describe, expect, it } from "vitest";
import { createMemoryLimits, DEFAULT_LIMITS } from "./limits";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const START = Date.UTC(2026, 9, 24, 10, 0, 0);

function setup(config = DEFAULT_LIMITS) {
  let now = START;
  const limits = createMemoryLimits(() => now, config);
  return {
    limits,
    advance(ms: number) {
      now += ms;
    },
  };
}

describe("memory limits", () => {
  it("allows 30 diagram writes a minute, refuses the 31st, allows again after 60 s", async () => {
    const { limits, advance } = setup();
    for (let i = 0; i < 30; i++) expect(await limits.allow("diagramWrite", "d1")).toBe(true);
    expect(await limits.allow("diagramWrite", "d1")).toBe(false);
    advance(MINUTE - 1);
    expect(await limits.allow("diagramWrite", "d1")).toBe(false);
    advance(1);
    expect(await limits.allow("diagramWrite", "d1")).toBe(true);
  });

  it("exhausted peeks without counting", async () => {
    const { limits, advance } = setup({ ...DEFAULT_LIMITS, site404: 2 });
    expect(await limits.exhausted("site404", "ip")).toBe(false);
    await limits.allow("site404", "ip");
    expect(await limits.exhausted("site404", "ip")).toBe(false);
    await limits.allow("site404", "ip");
    expect(await limits.exhausted("site404", "ip")).toBe(true);
    expect(await limits.exhausted("site404", "ip")).toBe(true);
    advance(HOUR);
    expect(await limits.exhausted("site404", "ip")).toBe(false);
  });

  it("slides the window instead of resetting it", async () => {
    const { limits, advance } = setup();
    for (let i = 0; i < 15; i++) await limits.allow("diagramWrite", "d1");
    advance(30_000);
    for (let i = 0; i < 15; i++) await limits.allow("diagramWrite", "d1");
    expect(await limits.allow("diagramWrite", "d1")).toBe(false);
    advance(30_000);
    // The first 15 have left the window, the second 15 have not.
    for (let i = 0; i < 15; i++) expect(await limits.allow("diagramWrite", "d1")).toBe(true);
    expect(await limits.allow("diagramWrite", "d1")).toBe(false);
  });

  it("counts per key", async () => {
    const { limits } = setup();
    for (let i = 0; i < 30; i++) await limits.allow("diagramWrite", "d1");
    expect(await limits.allow("diagramWrite", "d1")).toBe(false);
    expect(await limits.allow("diagramWrite", "d2")).toBe(true);
  });

  it("counts per kind", async () => {
    const { limits } = setup();
    for (let i = 0; i < 30; i++) await limits.allow("diagramWrite", "x");
    expect(await limits.allow("diagramWrite", "x")).toBe(false);
    expect(await limits.allow("siteIp", "x")).toBe(true);
  });

  it("allows 120 site requests a minute per IP", async () => {
    const { limits } = setup();
    for (let i = 0; i < 120; i++) expect(await limits.allow("siteIp", "1.2.3.4")).toBe(true);
    expect(await limits.allow("siteIp", "1.2.3.4")).toBe(false);
  });

  it("allows 30 site 404s an hour per IP", async () => {
    const { limits, advance } = setup();
    for (let i = 0; i < 30; i++) expect(await limits.allow("site404", "1.2.3.4")).toBe(true);
    expect(await limits.allow("site404", "1.2.3.4")).toBe(false);
    advance(HOUR);
    expect(await limits.allow("site404", "1.2.3.4")).toBe(true);
  });

  it("allows 300 creations per UTC day, then refuses until the next UTC day", async () => {
    const { limits, advance } = setup();
    for (let i = 0; i < 300; i++) expect(await limits.allow("dailyCreate", "global")).toBe(true);
    expect(await limits.allow("dailyCreate", "global")).toBe(false);
    // 10:00 UTC + 13 h is 23:00, still the same UTC day; the next midnight resets.
    advance(13 * HOUR);
    expect(await limits.allow("dailyCreate", "global")).toBe(false);
    advance(DAY - 13 * HOUR);
    expect(await limits.allow("dailyCreate", "global")).toBe(true);
  });

  it("takes other numbers from the config", async () => {
    const { limits } = setup({ ...DEFAULT_LIMITS, dailyCreate: 2 });
    expect(await limits.allow("dailyCreate", "global")).toBe(true);
    expect(await limits.allow("dailyCreate", "global")).toBe(true);
    expect(await limits.allow("dailyCreate", "global")).toBe(false);
  });
});
