import { LLMS_TXT } from "@/app/discoverability";

/** /llms.txt — the llms.txt convention: plain text, served as-is. */
export function GET() {
  return new Response(LLMS_TXT, {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
