import { describe, expect, it } from "vitest";
import pkg from "../../package.json";
import manifest from "../../server.json";
import { SERVER_VERSION } from "./version";

describe("server version", () => {
  it("comes from package.json, the single source", () => {
    expect(SERVER_VERSION).toBe(pkg.version);
  });

  it("matches the manifest published to the MCP registry", () => {
    expect(SERVER_VERSION).toBe(manifest.version);
  });
});
