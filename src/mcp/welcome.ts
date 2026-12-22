/**
 * The page a human gets when they open the machine endpoint in a browser (issue #66).
 *
 * `GET /mcp` with a browser's accept header used to fall through to the MCP handler, which
 * answers every non-POST with a 405 JSON-RPC refusal. That is correct for a client and
 * hostile for the visitor a shared link sends there. The rule is one comparison: a GET that
 * asks for `text/html` and not for `application/json` is a browser, so it gets a small static
 * page that points at the app. Everything else - the bare wildcard accept that curl sends by
 * default, an MCP client's
 * `application/json, text/event-stream`, no accept header at all - stays on the machine path
 * with the exact 405 body it had before.
 *
 * The page deliberately carries no script, no stylesheet link and no image: production runs a
 * nonce-based `script-src` with `default-src 'self'` (src/shared/contentSecurityPolicy.ts), so
 * anything loaded would be blocked, and a machine endpoint has no business shipping the app
 * bundle. Inline <style> is allowed by that policy (`style-src ... 'unsafe-inline'`), and the
 * copy is plain ASCII, so `content-type: text/html` needs no charset parameter.
 */
const WELCOME_PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Loops MCP server - machine endpoint</title>
    <style>
      :root { color-scheme: light dark; }
      * { box-sizing: border-box; }
      body { margin: 0; padding: 2rem 1.25rem; background: #f6f7f9; color: #1f2328;
        font: 16px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif; }
      main { max-width: 40rem; margin: 0 auto; background: #ffffff; border: 1px solid #d0d7de;
        border-radius: 10px; padding: 1.75rem 2rem; }
      h1 { font-size: 1.35rem; line-height: 1.3; margin: 0 0 0.75rem; }
      h2 { font-size: 1rem; margin: 1.75rem 0 0.5rem; }
      p { margin: 0 0 0.9rem; }
      code { background: #f0f2f5; border-radius: 4px; padding: 0.1rem 0.3rem;
        font: 0.9em/1.4 ui-monospace, "SFMono-Regular", Menlo, monospace; word-break: break-all; }
      ul { margin: 0 0 0.9rem; padding-left: 1.25rem; }
      li { margin: 0.15rem 0; }
      .lede { font-size: 1.05rem; }
      .note { color: #59636e; font-size: 0.9rem; margin-bottom: 0; }
      a { color: #0969da; }
      @media (prefers-color-scheme: dark) {
        body { background: #0d1117; color: #e6edf3; }
        main { background: #161b22; border-color: #3d444d; }
        code { background: #21262d; }
        .note { color: #9198a1; }
        a { color: #4493f8; }
      }
    </style>
  </head>
  <body>
    <main>
      <h1>This is the machine endpoint of the Loops MCP server</h1>
      <p class="lede">Nothing is broken - you are just not the audience for this address.</p>
      <p>
        This URL speaks the MCP protocol. AI agents connect to it from an MCP client of their
        choice - Claude Desktop, Cursor and others point at this URL - and get tools to create,
        edit and read causal loop diagrams.
      </p>
      <h2>Humans, start here</h2>
      <p>
        The diagrams are drawn in the browser, with live demos:
        <a href="https://loops.thijsmorlion.com">loops.thijsmorlion.com</a>.
      </p>
      <h2>Connecting an MCP client</h2>
      <p>Point the client at <code>https://loops.thijsmorlion.com/mcp</code> and send POSTs.</p>
      <ul>
        <li><code>create_diagram</code> - draw a new diagram and get its share link</li>
        <li><code>edit_diagram</code> - change an existing diagram</li>
        <li><code>get_diagram</code> - read a diagram back</li>
      </ul>
      <p class="note">
        A plain GET with no <code>text/html</code> in its Accept header still gets the JSON-RPC
        refusal this endpoint answers non-POST requests with.
      </p>
    </main>
  </body>
</html>
`;

/** The media types an Accept header asks for, lowercased and without their parameters. */
function acceptedTypes(accept: string | null): string[] {
  if (accept === null) return [];
  return accept
    .split(",")
    .map((entry) => entry.split(";")[0]?.trim().toLowerCase() ?? "")
    .filter((type) => type.length > 0);
}

/**
 * The welcome page for a browser-shaped GET, or null when the request belongs on the machine
 * path: not a GET, or an Accept header that asks for `application/json` or for no HTML at all.
 */
export function browserPage(req: Request): Response | null {
  if (req.method !== "GET") return null;
  const types = acceptedTypes(req.headers.get("accept"));
  if (!types.includes("text/html") || types.includes("application/json")) return null;
  return new Response(WELCOME_PAGE, {
    status: 200,
    headers: { "content-type": "text/html" },
  });
}
