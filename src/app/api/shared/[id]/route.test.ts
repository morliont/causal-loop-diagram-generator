import { afterEach, describe, expect, it } from "vitest";
import { createEmptyDiagram } from "@/model/diagram";
import { newUuid } from "@/model/uuid";
import { newSharedId } from "@/shared/record";
import { getRepo } from "@/shared/server";
import { DELETE, GET, PUT } from "./route";

const NOW = "2026-10-24T10:00:00.000Z";
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const url = (id: string, q = "") => `http://localhost:3000/api/shared/${id}${q}`;

async function seed() {
  const id = newSharedId();
  const diagram = createEmptyDiagram({ id: newUuid(), now: NOW });
  await getRepo().create({
    id,
    rev: 1,
    diagram,
    writers: [{ rev: 1, by: "agent" }],
    createdAt: NOW,
    updatedAt: NOW,
    lastAccessAt: NOW,
  });
  return { id, diagram };
}

const put = (id: string, body: string, headers: HeadersInit = {}) =>
  PUT(new Request(url(id), { method: "PUT", body, headers }), ctx(id));

afterEach(() => {
  delete (globalThis as { __sharedLimits?: unknown }).__sharedLimits;
});

describe("shared route", () => {
  it("GET returns the record with no-store", async () => {
    const { id } = await seed();
    const res = await GET(new Request(url(id)), ctx(id));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(((await res.json()) as { rev: number }).rev).toBe(1);
  });

  it("GET ?rev returns only the revision", async () => {
    const { id } = await seed();
    const res = await GET(new Request(url(id, "?rev")), ctx(id));
    expect(await res.json()).toEqual({ rev: 1 });
  });

  it("PUT rejects an oversize body with 413 and no-store", async () => {
    const { id } = await seed();
    const res = await put(id, "x".repeat(70_000));
    expect(res.status).toBe(413);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("PUT rejects invalid JSON with 400", async () => {
    const { id } = await seed();
    const res = await put(id, "{nope");
    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("PUT saves a valid diagram", async () => {
    const { id, diagram } = await seed();
    const res = await put(id, JSON.stringify({ baseRev: 1, diagram }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ rev: 2 });
  });

  it("DELETE answers 204 with no body and no-store", async () => {
    const { id } = await seed();
    const res = await DELETE(new Request(url(id), { method: "DELETE" }), ctx(id));
    expect(res.status).toBe(204);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.text()).toBe("");
  });

  it("keys the per-IP limit on the first x-forwarded-for entry", async () => {
    const { id } = await seed();
    const from = (ip: string) =>
      GET(new Request(url(id, "?rev"), { headers: { "x-forwarded-for": ip } }), ctx(id));
    for (let i = 0; i < 120; i++) {
      expect((await from(`198.51.100.9, 10.0.0.${i}`)).status).toBe(200);
    }
    expect((await from("198.51.100.9, 10.9.9.9")).status).toBe(429);
    expect((await from("198.51.100.10, 10.0.0.1")).status).toBe(200);
  });

  it("returns a generic 503 with no-store when a handler throws", async () => {
    const res = await GET(new Request(url("x")), { params: Promise.reject(new Error("boom")) });
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(JSON.stringify(await res.json())).not.toContain("boom");
  });
});
