import { describe, expect, it } from "vitest";
import { nameKey, normalizeName } from "./names";

describe("names", () => {
  it("trims and collapses whitespace", () => {
    expect(normalizeName("  Wait \n  time ")).toBe("Wait time");
  });

  it("normalises to NFC so accented names compare equal", () => {
    const decomposed = "Kwaliteit van de e\u0301n";
    expect(normalizeName(decomposed)).toBe("Kwaliteit van de én");
  });

  it("builds case-insensitive comparison keys", () => {
    expect(nameKey("Wait Time")).toBe(nameKey(" wait   time"));
  });
});
