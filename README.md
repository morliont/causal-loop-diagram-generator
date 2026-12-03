# Loops — causal loop diagrams, drawn in the chat and edited on a shared link

Loops is a **remote MCP server**. Add one URL to Claude and it can draw the causal loop diagram behind a problem as you talk: the variables involved, how they push on each other (signed links, delays), and the loops that keep the pattern going — with the reinforcing/balancing classification computed by the tool, not invented by the model.

Every diagram lives on a **shared link** (`/d/{id}`) you open in the browser to edit by hand. The assistant reads your edits back on the next tool call, so the conversation and the canvas stay in sync.

## Connect (2 minutes)

- **Claude (web):** Settings → Connectors → Add custom connector → paste `https://loops.thijsmorlion.com/mcp`. In a Claude Team or Enterprise org only an owner can add it — add once for the whole team.
- **Claude Code:** `claude mcp add --scope user --transport http loops https://loops.thijsmorlion.com/mcp`
- **Claude Desktop:** via `mcp-remote` (config snippet and screenshots on the [connect page](https://loops.thijsmorlion.com/connect)).

Loops is listed in the official MCP registry as `io.github.morliont/loops` ([browse listing](https://registry.modelcontextprotocol.io/v0/servers?search=morliont)).

## Ask it things like

1. "Every time we hire to clear the support backlog, it comes back within a quarter. Can you map out why?"
2. "Draw a causal loop diagram of how overtime, fatigue and mistakes affect each other in my team."
3. "Here's my diagram: https://loops.thijsmorlion.com/d/… I moved some things around. Can you add what happens when we automate onboarding?"

## Tools

| Tool | What it does | Behavior |
| --- | --- | --- |
| `create_diagram` | Creates a diagram from a title, context and a batch of commands; stores it on a new shared link. | destructive false, idempotent false |
| `edit_diagram` | Applies a batch of changes to an existing diagram by id or link; picks up edits made on the site. | destructive (removals), idempotent false |
| `get_diagram` | Reads the latest version of a diagram, including site edits. | read-only, idempotent |

Variables, links, polarities (`+`/`-`), delays and loop names are all explicit, reviewable commands — invalid commands come back with per-command reasons so the assistant can fix them. The connector design is in [`docs/specs/2026-10-24-chat-connector-design.md`](docs/specs/2026-10-24-chat-connector-design.md).

## Data & privacy

- No accounts, no sign-up, no API keys; the connector URL is the whole setup.
- Diagram content (title, variables, links, loop names and descriptions) is stored in Upstash Redis in the EU. **No chat transcripts are stored.**
- Anyone with a diagram's link can view and edit it — treat links like secrets.
- Diagrams are removed 90 days after they were last used; "Remove from server" is also available on the site.
- Rate limits: per-diagram write rate limit and a global daily cap on new diagrams.
- Full statement: [loops.thijsmorlion.com/privacy](https://loops.thijsmorlion.com/privacy)

## What it is not (yet)

- Qualitative diagramming only — no simulation (use Vensim/Stella/Insight Maker for quantitative modeling).
- Claude surfaces today (web, Desktop, Code); more clients to come.
- No per-user auth or private workspaces yet.

## Development

```bash
pnpm install
pnpm dev          # local app + connector dev server
pnpm test         # vitest unit tests
pnpm eval:report  # connector evals
pnpm lint && pnpm format:check && pnpm typecheck
```

- `server.json` follows the official [MCP registry manifest schema (2025-12-11)](https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json).
- Built with Next.js; the diagram canvas uses [React Flow](https://reactflow.dev).

## Deployment & operations

- `PUBLIC_BASE_URL`: the public origin, for example `https://loops.thijsmorlion.com`, without a trailing slash. Required in production; in production, requests on a `*.vercel.app` host are redirected to it by `src/proxy.ts`.
- `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`: the Upstash Redis store. Required in production. Without them outside production, an in-memory store is used.
- Alert: when the daily creation limit trips, `create_diagram` logs the fixed line `daily-create-fuse-tripped` (a warning, no content). Match that exact string in a Vercel log alert.
- Previews: when `VERCEL_ENV` is `preview`, links use `https://${VERCEL_BRANCH_URL}` (or `VERCEL_URL`), whatever `PUBLIC_BASE_URL` says.
- Logs: one line per MCP tool call, `mcp: tool=<name> outcome=<ok|error|failed> bytes=<diagram size>`; nothing else about the call.
- Optional limits: `LIMIT_DIAGRAM_WRITE_PER_MIN`, `LIMIT_DAILY_CREATE`, `LIMIT_SITE_IP_PER_MIN`, `LIMIT_SITE_404_PER_HOUR`.
- Optional alert: `ALERT_WEBHOOK_URL` gets one plain-text POST per day when the daily cap on new diagrams trips (an [ntfy.sh](https://ntfy.sh) topic URL works).

## Links

- Try it: [loops.thijsmorlion.com](https://loops.thijsmorlion.com)
- Setup guide: [loops.thijsmorlion.com/connect](https://loops.thijsmorlion.com/connect)
- Privacy: [loops.thijsmorlion.com/privacy](https://loops.thijsmorlion.com/privacy)
