import { describe, expect, it } from "vitest";
import { deviceKind, feedbackUrl } from "./tally";

describe("deviceKind", () => {
  it("tells computers, tablets and phones apart", () => {
    expect(deviceKind(1400, false)).toBe("computer");
    expect(deviceKind(500, false)).toBe("computer");
    expect(deviceKind(1024, true)).toBe("tablet");
    expect(deviceKind(390, true)).toBe("phone");
  });
});

describe("feedbackUrl", () => {
  it("opens the form with the context filled in", () => {
    expect(feedbackUrl({ diagram: "R&D / Q3", device: "phone" })).toBe(
      "https://tally.so/r/7RBqK6?diagram=R%26D+%2F+Q3&device=phone",
    );
  });
});
