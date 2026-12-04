import { describe, expect, it } from "vitest";
import { GLAMA_URL } from "./site-metadata";

describe("site metadata", () => {
  it("links to the Glama connector listing the directory PR names", () => {
    expect(GLAMA_URL).toBe("https://glama.ai/mcp/connectors/io.github.morliont/loops");
  });
});
