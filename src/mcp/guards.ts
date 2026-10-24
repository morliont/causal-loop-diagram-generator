import { CAPS } from "@/model/caps";

export const MAX_BODY_BYTES = CAPS.requestBodyBytes;

/** Browsers' cross-site origins we accept; requests without an Origin (server to server) pass. */
const ALLOWED_ORIGINS = new Set(["https://claude.ai", "https://claude.com", "https://chatgpt.com"]);

const reject = (status: number, message: string) =>
  Response.json({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }, { status });

/**
 * Spec §9.3: validate Origin when present and cap the body at 64 KB.
 * Returns a response to send back, or the request to hand on (its body already read once).
 */
export async function checkRequest(req: Request): Promise<Request | Response> {
  const origin = req.headers.get("origin");
  if (origin !== null && !ALLOWED_ORIGINS.has(origin)) return reject(403, "Origin not allowed.");

  if (req.method !== "POST") return req;
  const declared = Number(req.headers.get("content-length"));
  if (declared > MAX_BODY_BYTES) return reject(413, "Request too large.");
  const body = await req.text();
  if (new TextEncoder().encode(body).byteLength > MAX_BODY_BYTES) {
    return reject(413, "Request too large.");
  }
  return new Request(req.url, { method: req.method, headers: req.headers, body });
}
