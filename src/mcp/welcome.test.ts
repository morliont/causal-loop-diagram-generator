import { describe, expect, it, vi } from "vitest";
import type { AgentDeps } from "@/agent/tools";
import { allowAll } from "@/limits/limits";
import { createMemoryRepo } from "@/shared/repo";
import { handleMcp } from "./handle";

/** The exact bytes the machine path answers a non-POST with; pinned by issue #66. */
const MACHINE_REFUSAL =
  '{"jsonrpc":"2.0","error":{"code":-32000,"message":"Method not allowed."},"id":null}';

const deps = (): AgentDeps => ({
  repo: createMemoryRepo(),
  limits: allowAll,
  now: () => "2026-10-24T10:00:00.000Z",
  baseUrl: "https://loops.example.com",
});

const get = (accept?: string) =>
  new Request("https://loops.example.com/mcp", {
    method: "GET",
    ...(accept === undefined ? {} : { headers: { accept } }),
  });

/**
 * What a browser sends for a top-level navigation, and what a curl without flags
 * sends: the two shapes the issue pins as the human door and the machine door.
 */
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const CURL = "*/*";
const MCP_CLIENT = "application/json, text/event-stream";

describe("GET /mcp from a browser", () => {
  it("serves the welcome page to text/html", async () => {
    const res = await handleMcp(get("text/html"), deps);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html");
    const body = await res.text();
    expect(body).toContain("loops.thijsmorlion.com");
    expect(body).toContain("MCP");
    expect(body).not.toContain('"jsonrpc"');
  });

  it("serves it to the accept header a real browser sends", async () => {
    const res = await handleMcp(get(BROWSER), deps);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html");
  });

  it("reads the type, not the parameters, of an accept entry", async () => {
    const res = await handleMcp(get("text/html;q=0.9"), deps);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html");
  });

  it("is plain, self-contained HTML: no scripts and nothing loaded from outside", async () => {
    const body = await (await handleMcp(get("text/html"), deps)).text();
    expect(body.toLowerCase()).not.toContain("<script");
    expect(body).not.toMatch(/\ssrc=/i);
    expect(body).not.toMatch(/<link\b/i);
  });

  it("does not need the storage dependencies to render", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await handleMcp(get("text/html"), () => {
      throw new Error("UPSTASH token missing");
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("loops.thijsmorlion.com");
  });
});

describe("GET /mcp from a machine", () => {
  it.each([
    ["curl's default", CURL],
    ["an MCP client", MCP_CLIENT],
    ["both doors asked for", "text/html, application/json"],
    ["an empty accept", ""],
  ])("keeps the byte-identical 405 for %s", async (_shape, accept) => {
    const res = await handleMcp(get(accept), deps);
    expect(res.status).toBe(405);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.text()).toBe(MACHINE_REFUSAL);
  });

  it("keeps the 405 when no accept header is sent at all", async () => {
    const res = await handleMcp(get(), deps);
    expect(res.status).toBe(405);
    expect(await res.text()).toBe(MACHINE_REFUSAL);
  });
});
