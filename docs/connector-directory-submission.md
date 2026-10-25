# Connectors Directory submission (draft)

Draft answers for Anthropic's Connectors Directory form. Check the fields and criteria against
the current submission page before sending; they change.

## Listing

- **Name:** Loops
- **Tagline:** Causal loop diagrams, drawn in the chat and edited on a shared link.
- **Server URL:** https://loops.thijsmorlion.com/mcp (streamable HTTP)
- **Website / docs:** https://loops.thijsmorlion.com/connect
- **Privacy policy:** https://loops.thijsmorlion.com/privacy
- **Support contact:** TODO (personal address, not the work one)
- **Logo:** TODO (square SVG or PNG)
- **Category:** Productivity / thinking tools
- **Authentication:** none

## Description

Loops helps people see why a problem keeps coming back. Describe the situation in your own
words, and Claude draws a causal loop diagram: the variables involved, how they push on each
other, and the loops that keep the pattern going. Each diagram lives on a link you can open,
rearrange and edit in the browser, and Claude can pick up those edits later in the
conversation.

It suits managers, coaches, teachers, product people and anyone working on a stubborn
problem: quick fixes that backfire, workloads that grow the more people work, a backlog that
keeps returning.

## Example prompts

1. "Every time we hire to clear the support backlog, it comes back within a quarter. Can you
   map out why?"
2. "Draw a causal loop diagram of how overtime, fatigue and mistakes affect each other in my
   team."
3. "Here's my diagram: https://loops.thijsmorlion.com/d/… I moved some things around. Can you
   add what happens when we automate the onboarding?"

## Tools

| Tool             | What it does                                                                                              | Annotations                                                                   |
| ---------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `create_diagram` | Creates a diagram from a title, optional context and a batch of commands; stores it on a new shared link. | title “Create diagram”; destructive false, idempotent false, open world false |
| `edit_diagram`   | Applies a batch of changes to an existing diagram by id or link; can remove variables or links.           | title “Edit diagram”; destructive true, idempotent false, open world false    |
| `get_diagram`    | Reads the latest version of a diagram, including edits made on the site.                                  | title “Read diagram”; read-only true, idempotent true, open world false       |

## Data handling

- **Stored:** the diagram content (title, variables, links, loop names and descriptions), on
  Upstash Redis in the EU.
- **Not stored:** no accounts, no chat transcripts, no personal data beyond what people type
  into a diagram.
- **Retention:** diagrams are removed 90 days after they were last used.
- **Access:** anyone with a diagram's link can view and edit it. Users are told so on the
  site and in the privacy page.
- **Limits:** per-diagram write rate limit and a global daily cap on new diagrams.
- **Analytics:** Vercel Web Analytics on the website only, with diagram ids redacted from
  paths. None on the MCP endpoint.

## Before submitting

- [x] Add a `title` and the remaining annotations (`openWorldHint`, `idempotentHint`) to each
      tool.
- [x] Merge the mcp-handler 2 / ext-apps 2 migration and re-check production.
- [ ] Test end to end with a personal account in claude.ai (web) and Claude Desktop.
- [ ] Fill in the support contact and logo.
- [ ] Decide whether open-link editing is acceptable for a directory listing, or add an
      optional read-only share link first.
- [x] Publish `server.json` to the MCP Registry (`mcp-publisher publish`).
