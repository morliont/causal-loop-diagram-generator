import { describe, expect, it } from "vitest";
import { readCapped } from "./readCapped";

const enc = new TextEncoder();

function chunked(chunks: string[], afterLast?: () => void): ReadableStream<Uint8Array> {
  let i = 0;
  return new ReadableStream({
    pull(controller) {
      const chunk = chunks[i++];
      if (chunk === undefined) {
        afterLast?.();
        controller.close();
        return;
      }
      controller.enqueue(enc.encode(chunk));
    },
  });
}

const post = (body: ReadableStream<Uint8Array> | string, headers: HeadersInit = {}) =>
  new Request("http://x.test/", {
    method: "POST",
    body,
    headers,
    ...(typeof body === "string" ? {} : { duplex: "half" }),
  } as RequestInit);

describe("readCapped", () => {
  it("returns the text of a body at the cap", async () => {
    expect(await readCapped(post("x".repeat(10)), 10)).toEqual({ ok: true, text: "x".repeat(10) });
  });

  it("reads a chunked body at the cap", async () => {
    const out = await readCapped(post(chunked(["aaaaa", "bbbbb"])), 10);
    expect(out).toEqual({ ok: true, text: "aaaaabbbbb" });
  });

  it("rejects an oversize body", async () => {
    expect(await readCapped(post("x".repeat(11)), 10)).toEqual({ ok: false });
  });

  it("rejects a declared length over the cap without reading", async () => {
    const out = await readCapped(post("x", { "content-length": "11" }), 10);
    expect(out).toEqual({ ok: false });
  });

  it("stops pulling a chunked body once it is over the cap", async () => {
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        if (pulled > 20) throw new Error("read past the cap");
        controller.enqueue(enc.encode("x".repeat(4)));
      },
    });
    expect(await readCapped(post(stream), 10)).toEqual({ ok: false });
    expect(pulled).toBeLessThanOrEqual(5);
  });

  it("counts bytes, not characters", async () => {
    expect(await readCapped(post("é".repeat(6)), 10)).toEqual({ ok: false });
  });

  it("reads an empty body as empty text", async () => {
    expect(await readCapped(new Request("http://x.test/", { method: "PUT" }), 10)).toEqual({
      ok: true,
      text: "",
    });
  });
});
