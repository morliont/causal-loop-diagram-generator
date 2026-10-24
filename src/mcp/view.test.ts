import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { allowAll } from "@/limits/limits";
import { createMemoryRepo } from "@/shared/repo";
import { buildMcpServer } from "./server";
import { VIEW_URI, viewHtml } from "./view";

const MIME = "text/html;profile=mcp-app";

async function connect() {
  const server = buildMcpServer({
    repo: createMemoryRepo(),
    limits: allowAll,
    now: () => "2026-10-24T10:00:00.000Z",
    baseUrl: "https://loops.example.com",
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

describe("in-chat view", () => {
  it("is listed as an MCP Apps resource", async () => {
    const { resources } = await (await connect()).listResources();
    const view = resources.find((r) => r.uri === VIEW_URI);
    expect(view?.mimeType).toBe(MIME);
  });

  it("reads back as the self-contained page, asking for no network access", async () => {
    const { contents } = await (await connect()).readResource({ uri: VIEW_URI });
    expect(contents).toHaveLength(1);
    const page = contents[0] as { uri: string; mimeType: string; text: string; _meta?: unknown };
    expect(page.uri).toBe(VIEW_URI);
    expect(page.mimeType).toBe(MIME);
    expect(page.text).toBe(viewHtml());
    expect(page._meta).toEqual({ ui: { csp: { connectDomains: [], resourceDomains: [] } } });
  });

  it("loads nothing from outside the page", () => {
    const html = viewHtml();
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).not.toMatch(/src\s*=/i);
    expect(html).toContain("<script>");
    expect(html).toContain("ui/initialize");
  });

  it("is declared by every tool", async () => {
    const { tools } = await (await connect()).listTools();
    expect(tools).toHaveLength(3);
    for (const t of tools) {
      expect(t._meta?.ui).toEqual({ resourceUri: VIEW_URI });
      expect(t._meta?.["ui/resourceUri"]).toBe(VIEW_URI);
    }
  });
});
