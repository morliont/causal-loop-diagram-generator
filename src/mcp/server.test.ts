import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { describe, expect, it, vi } from "vitest";
import { allowAll } from "@/limits/limits";
import { createMemoryRepo } from "@/shared/repo";
import type { AgentDeps } from "@/agent/tools";
import { SERVER_INSTRUCTIONS, TOOL_DESCRIPTIONS } from "./instructions";
import { checkRequest, MAX_BODY_BYTES } from "./guards";
import { handleMcp } from "./handle";
import { buildMcpServer } from "./server";
import { SERVER_VERSION } from "./version";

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
  it("reports the package version, not a hard-coded one", async () => {
    expect((await connect()).getServerVersion()).toEqual({
      name: "loops",
      version: SERVER_VERSION,
    });
  });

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
    expect(by.get_diagram?.idempotentHint).toBe(true);
    expect(by.create_diagram?.idempotentHint).toBe(false);
    for (const t of tools) {
      expect(t.title).toMatch(/^[A-Z][a-z]+ diagram$/);
      expect(t.annotations?.openWorldHint).toBe(false);
    }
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
    const res = await client.callTool({
      name: "edit_diagram",
      arguments: {
        diagram: c.id,
        commands: [{ op: "moveVariable", variable: "v1", position: { x: 1, y: 1 } }],
      },
    });
    expect(res.isError).toBe(true);
    expect((res.content as { text: string }[])[0]?.text).toContain("Input validation error");
  });

  it("takes lockVariable and unlockVariable over the wire (#72)", async () => {
    const client = await connect();
    const c = (
      await client.callTool({ name: "create_diagram", arguments: { title: "Orders", commands } })
    ).structuredContent as Structured;
    const locked = await client.callTool({
      name: "edit_diagram",
      arguments: { diagram: c.id, commands: [{ op: "lockVariable", variable: "v1" }] },
    });
    expect(locked.isError).toBeFalsy();
    const l = locked.structuredContent as Structured & {
      variables: { id: string; name: string; locked?: boolean }[];
    };
    expect(l.variables.find((v) => v.id === "v1")).toEqual({
      id: "v1",
      name: "Orders",
      locked: true,
    });

    const refused = await client.callTool({
      name: "edit_diagram",
      arguments: {
        diagram: c.id,
        commands: [{ op: "updateVariable", variable: "v1", name: "Order volume" }],
      },
    });
    const r = refused.structuredContent as Structured & {
      rejected: { index: number; reason: string; locked?: string[] }[];
    };
    expect(r.rejected).toEqual([
      { index: 0, reason: "variable v1 (Orders) is locked — build around it", locked: ["v1"] },
    ]);

    const unlocked = await client.callTool({
      name: "edit_diagram",
      arguments: { diagram: c.id, commands: [{ op: "unlockVariable", variable: "v1" }] },
    });
    const u = unlocked.structuredContent as Structured & {
      variables: { id: string; name: string; locked?: boolean }[];
    };
    expect(u.variables.find((v) => v.id === "v1")).toEqual({ id: "v1", name: "Orders" });
  });

  it("turns a throwing repo into the storage failure text", async () => {
    const d = deps();
    d.repo.get = async () => {
      throw new Error("secret record contents");
    };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const server = buildMcpServer(d);
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "1" });
    await Promise.all([server.connect(a), client.connect(b)]);
    const res = await client.callTool({
      name: "get_diagram",
      arguments: { diagram: "AAAAAAAAAAAAAAAAAAAAAA" },
    });
    expect(res.isError).toBe(true);
    const text = (res.content as { text: string }[])[0]?.text;
    expect(text).toBe("The diagram could not be stored. Please try again.");
  });

  it("answers get_diagram with a helpful, id-echoing error for an unknown id", async () => {
    const client = await connect();
    const id = "BBBBBBBBBBBBBBBBBBBBBB";
    const res = await client.callTool({ name: "get_diagram", arguments: { diagram: id } });
    expect(res.isError).toBe(true);
    expect(res.structuredContent).toBeUndefined();
    const text = (res.content as { text: string }[])[0]?.text;
    expect(text).toBe(
      `Diagram \`${id}\` not found. It may have been deleted, or the share link is wrong. Create a new diagram with \`create_causal_loop_diagram\`, then share \`loops.thijsmorlion.com/d/<new-id>\`.`,
    );
  });

  it("logs one content-free line per tool call: tool, outcome, size", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const client = await connect();
    await client.callTool({
      name: "create_diagram",
      arguments: { title: "Very secret title", commands },
    });
    await client.callTool({
      name: "get_diagram",
      arguments: { diagram: "AAAAAAAAAAAAAAAAAAAAAA" },
    });
    const lines = info.mock.calls.map((c) => String(c[0]));
    info.mockRestore();
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^mcp: tool=create_diagram outcome=ok bytes=\d+$/);
    expect(lines[1]).toBe("mcp: tool=get_diagram outcome=error bytes=0");
    expect(lines.join("\n")).not.toMatch(/secret|Orders|Backlog/);
  });

  it("keeps instructions and descriptions short", () => {
    expect(SERVER_INSTRUCTIONS.length).toBeLessThan(2500);
    expect(SERVER_INSTRUCTIONS).toContain("second and third loop");
    expect(SERVER_INSTRUCTIONS).toContain("go up or down");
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
    const body = `"${"x".repeat(MAX_BODY_BYTES - 2)}"`;
    const out = (await checkRequest(post({ body }))) as Request;
    expect(await out.text()).toBe(body);
  });
});

describe("handleMcp", () => {
  const post = (body: string) =>
    new Request("https://loops.example.com/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body,
    });

  it("answers malformed JSON with a 400 parse error, without calling the handler", async () => {
    const res = await handleMcp(post("{nope"), () => deps());
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    });
  });

  it("answers throwing deps with a 500 internal error and no internal text", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await handleMcp(post('{"jsonrpc":"2.0","id":1,"method":"tools/list"}'), () => {
      throw new Error("UPSTASH token missing");
    });
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain("UPSTASH");
    expect(JSON.parse(text).error).toEqual({ code: -32603, message: "Internal error" });
  });

  it.each(["{}", "[]", '"x"', "null", "1"])(
    "answers the JSON that is not JSON-RPC %s at once instead of hanging",
    async (body) => {
      const res = await handleMcp(post(body), () => deps());
      expect([400, 202]).toContain(res.status);
    },
    2_000,
  );

  it("ends a 2026-07-28 subscriptions/listen stream at once instead of holding it open", async () => {
    const version = "2026-07-28";
    const req = post(
      JSON.stringify({
        jsonrpc: "2.0",
        id: "listen:0",
        method: "subscriptions/listen",
        params: {
          notifications: { toolsListChanged: true, resourcesListChanged: true },
          _meta: {
            "io.modelcontextprotocol/protocolVersion": version,
            "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" },
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        },
      }),
    );
    req.headers.set("mcp-protocol-version", version);
    req.headers.set("mcp-method", "subscriptions/listen");
    const res = await handleMcp(req, () => deps());
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('"resultType":"complete"');
  }, 2_000);

  it("serves a valid request", async () => {
    const res = await handleMcp(post('{"jsonrpc":"2.0","id":1,"method":"tools/list"}'), () =>
      deps(),
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("create_diagram");
  });

  it("answers initialize with the package version, not a hard-coded one", async () => {
    const res = await handleMcp(
      post(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2026-07-28",
            capabilities: {},
            clientInfo: { name: "test", version: "1" },
          },
        }),
      ),
      () => deps(),
    );
    expect(res.status).toBe(200);
    // Streamable HTTP answers on an SSE stream: one "data: <json>" line per message.
    const data = (await res.text()).split("\n").find((line) => line.startsWith("data: "));
    const message = JSON.parse(data?.slice("data: ".length) ?? "null") as {
      result: { serverInfo: unknown };
    };
    expect(message.result.serverInfo).toEqual({ name: "loops", version: SERVER_VERSION });
  });
});
