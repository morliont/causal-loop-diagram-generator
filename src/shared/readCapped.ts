/**
 * Reads a request body as text, giving up once it passes `max` bytes. A declared
 * content-length over the cap is refused unread; a streamed body is cancelled as soon
 * as the running count goes over, so an oversize upload is never fully buffered.
 */
export async function readCapped(
  req: Request,
  max: number,
): Promise<{ ok: true; text: string } | { ok: false }> {
  if (Number(req.headers.get("content-length")) > max) return { ok: false };
  if (!req.body) return { ok: true, text: "" };
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return { ok: false };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(bytes) };
}
