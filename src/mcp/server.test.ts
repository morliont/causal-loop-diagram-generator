import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { allowAll } from "@/limits/limits";
import { createMemoryRepo } from "@/shared/repo";
import type { AgentDeps } from "@/agent/tools";
import { SERVER_INSTRUCTIONS, TOOL_DESCRIPTIONS } from "./instructions";
import { checkRequest, MAX_BODY_BYTES } from "./guards";
import { buildMcpServer } from "./server";

const deps = (): AgentDeps => ({
  repo: createMemoryRepo(),
  limits: allowAll,
  now: () => "2026-10-24T10:00:00.000Z",
  baseUrl: "https://loops.example.com",
});

async function connect() {
  const server = buildMcpServer(deps());
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

const commands = [
  { op: "addVariable", tempId: "t1", name: "Orders", description: "Orders per week" },
  { op: "addVariable", tempId: "t2", name: "Backlog", description: "Open orders" },
  { op: "addLink", from: "t1", to: "t2", polarity: "+", explanation: "More orders pile up" },
  {
    op: "addLink",
    from: "t2",
    to: "t1",
    polarity: "-",
    explanation: "A long backlog scares buyers",
  },
];

type Structured = { id: string; rev: number; link: string; loops: unknown[] };

describe("MCP server", () => {
  it("lists exactly the three tools with descriptions and annotations", async () => {
    const { tools } = await (await connect()).listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "create_diagram",
      "edit_diagram",
      "get_diagram",
    ]);
    for (const t of tools) expect(t.description?.length).toBeGreaterThan(20);
    const by = Object.fromEntries(tools.map((t) => [t.name, t.annotations]));
    expect(by.get_diagram?.readOnlyHint).toBe(true);
    expect(by.edit_diagram?.destructiveHint).toBe(true);
    expect(by.create_diagram?.destructiveHint).toBe(false);
  });

  it("create_diagram then get_diagram with the link returns the same rev and loops", async () => {
    const client = await connect();
    const created = await client.callTool({
      name: "create_diagram",
      arguments: { title: "Orders", commands },
    });
    expect(created.isError).toBeFalsy();
    const c = created.structuredContent as Structured;
    expect(c.loops.length).toBeGreaterThan(0);
    const got = await client.callTool({ name: "get_diagram", arguments: { diagram: c.link } });
    const g = got.structuredContent as Structured;
    expect(g.rev).toBe(c.rev);
    expect(g.loops).toEqual(c.loops);
    expect((got.content as { type: string; text: string }[])[0]?.type).toBe("text");
  });

  it("edit_diagram applies to the stored diagram", async () => {
    const client = await connect();
    const c = (
      await client.callTool({ name: "create_diagram", arguments: { title: "Orders", commands } })
    ).structuredContent as Structured;
    const edited = await client.callTool({
      name: "edit_diagram",
      arguments: { diagram: c.id, commands: [{ op: "setTitle", title: "Renamed" }] },
    });
    expect((edited.structuredContent as Structured).rev).toBe(2);
  });

  it("rejects moveVariable at the schema", async () => {
    const client = await connect();
    const c = (
      await client.callTool({ name: "create_diagram", arguments: { title: "Orders", commands } })
    ).structuredContent as Structured;
    const res = await client
      .callTool({
        name: "edit_diagram",
        arguments: {
          diagram: c.id,
          commands: [{ op: "moveVariable", variable: "v1", position: { x: 1, y: 1 } }],
        },
      })
      .catch(() => ({ isError: true }));
    expect(res.isError).toBe(true);
  });

  it("keeps instructions and descriptions short", () => {
    expect(SERVER_INSTRUCTIONS.length).toBeLessThan(2500);
    for (const text of Object.values(TOOL_DESCRIPTIONS)) expect(text.length).toBeLessThan(1200);
  });
});

describe("checkRequest", () => {
  const post = (init: { origin?: string; body?: string; length?: string } = {}) =>
    new Request("https://loops.example.com/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(init.origin ? { origin: init.origin } : {}),
        ...(init.length ? { "content-length": init.length } : {}),
      },
      body: init.body ?? "{}",
    });

  it("allows an absent Origin and the allowed origins", async () => {
    for (const origin of [
      undefined,
      "https://claude.ai",
      "https://claude.com",
      "https://chatgpt.com",
    ]) {
      const out = await checkRequest(post({ origin }));
      expect(out).toBeInstanceOf(Request);
    }
  });

  it("rejects other origins with 403", async () => {
    const out = await checkRequest(post({ origin: "https://evil.example" }));
    expect(out).toBeInstanceOf(Response);
    expect((out as Response).status).toBe(403);
  });

  it("rejects declared and actual oversize bodies with 413", async () => {
    const declared = await checkRequest(post({ length: String(MAX_BODY_BYTES + 1) }));
    expect((declared as Response).status).toBe(413);
    const actual = await checkRequest(post({ body: "x".repeat(MAX_BODY_BYTES + 1) }));
    expect((actual as Response).status).toBe(413);
  });

  it("passes a body at the limit through intact", async () => {
    const body = "x".repeat(MAX_BODY_BYTES);
    const out = (await checkRequest(post({ body }))) as Request;
    expect(await out.text()).toBe(body);
  });
});
