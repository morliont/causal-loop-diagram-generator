# Loops: owner guide

Everything needed to run, move and finish Loops without the old Claude account or laptop.
Written 26 October 2026.

## 1. What Loops is and where it lives

Loops draws causal loop diagrams in a Claude chat (through an MCP connector) and keeps each
diagram on a shared link that people can open and edit in the browser.

| What                         | Where                                                                      | Account           |
| ---------------------------- | -------------------------------------------------------------------------- | ----------------- |
| Live site                    | https://loops.thijsmorlion.com                                             |                   |
| MCP endpoint                 | https://loops.thijsmorlion.com/mcp                                         |                   |
| Setup instructions for users | https://loops.thijsmorlion.com/connect                                     |                   |
| Privacy page                 | https://loops.thijsmorlion.com/privacy                                     |                   |
| Code                         | github.com/morliont/causal-loop-diagram-generator (private)                | GitHub `morliont` |
| Hosting                      | Vercel project `causal-loop-diagram-generator` (team `morlionts-projects`) | Vercel `morliont` |
| Database                     | Upstash Redis `loops-prod`, EU region                                      | Upstash           |
| DNS                          | thijsmorlion.com on Cloudflare (DNS only, no proxy)                        | Cloudflare        |
| MCP Registry listing         | `io.github.morliont/loops` on registry.modelcontextprotocol.io             | GitHub `morliont` |
| Security scanning            | Aikido, on every pull request                                              | Aikido            |
| Git commits                  | thijs.morlion@gmail.com                                                    |                   |

None of this belongs to Peripass. Only the Claude account and (if it is a company machine) the
laptop do.

## 2. Moving to a new Claude account and machine

Claude conversations and Claude Code sessions cannot be moved between accounts. That is fine:
everything that matters is in the repository.

What lives in the repository, and so moves with GitHub:

- All code, tests and CI (`.github/workflows/ci.yml`).
- The designs and plans in `docs/specs` and `docs/plans`, including `docs/plans/backlog.md`.
- `AGENTS.md` / `CLAUDE.md`, which a new Claude Code session reads automatically.
- `server.json` (MCP Registry entry) and this guide.

What lives only on the current laptop. Copy these to a personal drive before you leave if you
want them:

- `Resources/` (the Meadows book PDF and the tools landscape PDF) and `spikes/` (layout
  experiments). Both are git-ignored on purpose.
- `.superpowers/` (scratch notes from earlier build sessions). Not needed; can be deleted.
- `~/.claude/projects/...` (Claude Code transcripts and memory). Not needed.

Nothing else is unpublished: every branch with work on it has been merged. The one local
branch with an unmerged commit (`claude/can-you-fix-1b1912`) is superseded by newer upgrades
and can be deleted.

### Setting up on the new machine

1. Install Node (version in `.nvmrc`), pnpm, the GitHub CLI and the Vercel CLI.
2. `gh auth login` with `morliont`, then
   `gh repo clone morliont/causal-loop-diagram-generator`.
3. In the repository: `pnpm install`, then `pnpm dev`. Locally it uses an in-memory store, so
   no secrets are needed.
4. `vercel login` and `vercel link` if you want to look at deployments or logs from the
   terminal.
5. Install Claude Code with your new personal Claude account and open it in the repository.
6. Add the connector to Claude Code:
   `claude mcp add --scope user --transport http loops https://loops.thijsmorlion.com/mcp`
7. In claude.ai: Settings, Connectors, Add custom connector, URL
   `https://loops.thijsmorlion.com/mcp`. Claude Desktop uses the same connectors.
8. Only when you need to update the registry entry: `brew install mcp-publisher`, then
   `mcp-publisher login github`.

## 3. Submitting to Anthropic's Connectors Directory

Submit from your personal Claude account, not the Peripass one: the listing belongs to the
account that submits it. Any paid plan (Pro or Max) can submit.

Source: https://claude.com/docs/connectors/building/submission (re-read it before submitting;
the form changes).

### Before you open the form

- [ ] Test as a custom connector in claude.ai (web) and Claude Desktop. Run all three tools:
      create a diagram, edit it, then read it back after changing something on the site.
- [ ] Take 3 to 5 screenshots while testing. Loops counts as an "MCP App" because it shows
      the diagram inside the chat, so screenshots are required: PNG, at least 1000px wide,
      cropped to the diagram view only (no prompt in the picture). Write down the prompt that
      produced each one.
- [ ] Make an icon (square). The repository has none yet.
- [ ] Choose a personal support email address.
- [ ] Decide on open-link editing: anyone with a diagram's link can edit it. That is stated on
      the site and the privacy page, so it is acceptable to submit as is. A read-only share
      link would be a later improvement.

### Where

https://claude.ai/directory/manage, then **Submit new**, then **MCP connector**. Progress is
saved in the browser.

### What to enter, step by step

1. **Connection:** `https://loops.thijsmorlion.com/mcp`. One URL for all users.
2. **Tools:** read from the server automatically. All three tools have a title and hints, so
   nothing should be flagged.
3. **Listing:**
   - Name: `Loops`
   - One-liner (max 200 characters): Causal loop diagrams, drawn in the chat and edited on a
     shared link.
   - Description (max 2,000 characters): see "Description" below.
   - Categories (1 to 5): for example Productivity and Education.
   - Documentation URL: `https://loops.thijsmorlion.com/connect`
   - Privacy policy URL: `https://loops.thijsmorlion.com/privacy`
   - Support contact: your personal email.
   - Icon.
   - Slug: `loops`. It cannot be changed once published.
4. **Use cases:** mapping problems that keep coming back, side effects of fixes, vicious and
   virtuous circles. Users need nothing beforehand: no account, no plan. The connector reads
   and writes data.
5. **Company:** your own name, your website, your personal email as primary contact.
6. **Authentication:** not required.
7. **Data handling:** your own API. No personal health data, no sponsored content.
8. **Test & launch:** no test account needed. Reviewer instructions: "Add
   https://loops.thijsmorlion.com/mcp as a custom connector, then ask: Draw a causal loop
   diagram of why our support backlog keeps coming back after every hiring round. Open the
   link in the answer, move or edit something, and ask Claude to read the diagram again."
   Confirm that you ran every tool yourself.
9. **Compliance:** seven acknowledgments, all required. Read the Directory Policy
   (https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy) and
   Terms (https://support.claude.com/en/articles/13145338-anthropic-software-directory-terms)
   first.
10. **Review and submit:** fix any quality warnings, then submit.

Optional field: **allowed link URIs**, enter `https://loops.thijsmorlion.com` so opening a
diagram link from the chat does not ask for confirmation each time.

### Description

Loops helps people see why a problem keeps coming back. Describe the situation in your own
words, and Claude draws a causal loop diagram: the variables involved, how they push on each
other, and the loops that keep the pattern going. Each diagram lives on a link you can open,
rearrange and edit in the browser, and Claude can pick up those edits later in the
conversation.

It suits managers, coaches, teachers, product people and anyone working on a stubborn
problem: quick fixes that backfire, workloads that grow the more people work, a backlog that
keeps returning.

### Example prompts (also for the screenshots)

1. "Every time we hire to clear the support backlog, it comes back within a quarter. Can you
   map out why?"
2. "Draw a causal loop diagram of how overtime, fatigue and mistakes affect each other in my
   team."
3. "Here's my diagram: (link). I moved some things around. Can you add what happens when we
   automate the onboarding?"

### Data handling facts (if asked)

- Stored: diagram content only (title, variables, links, loop names and descriptions), in
  Upstash Redis in the EU.
- No accounts, no chat transcripts, no personal data beyond what people type into a diagram.
- Diagrams are deleted 90 days after they were last used.
- Anyone with a diagram's link can view and edit it.
- Rate limits per diagram and a daily cap on new diagrams.
- Vercel Web Analytics on the website only, with diagram ids removed from paths. None on the
  MCP endpoint.

### After submitting

An automated check runs; if it passes, Loops is listed as a "Community" connector. Some
submissions also get a human review. Status and feedback appear in the same portal.
Escalations: mcp-review@anthropic.com.

## 4. Running it

- **Deploying:** merge a pull request into `main`; Vercel deploys automatically. Pull requests
  get a preview deployment (behind Vercel login) with an in-memory store.
- **Checks:** CI runs lint, typecheck, format check and tests (`pnpm lint`, `pnpm typecheck`,
  `pnpm format:check`, `pnpm test`). Aikido scans every pull request.
- **Dependencies:** `pnpm-workspace.yaml` refuses packages published less than 3 days ago
  (`minimumReleaseAge`). If an upgrade fails, wait a few days or pick the previous version.
- **Environment variables (Vercel, production):** `PUBLIC_BASE_URL`,
  `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (or the `KV_REST_API_*` names Vercel's
  Upstash integration sets). Optional: the `LIMIT_*` variables in the README and
  `ALERT_WEBHOOK_URL`.
- **MCP Registry:** no need to republish on deploys; the entry only points at the URL. Only when
  `server.json` changes (description, URL): raise `version`, then `mcp-publisher publish`
  from the repository root.
- **Directory listing:** updates to the server reach users without resubmitting. Small changes
  to tools are re-checked automatically; big changes may need another review.

## 5. Still open

- [ ] Connectors Directory submission (section 3).
- [ ] Set `ALERT_WEBHOOK_URL` in Vercel, for example an ntfy.sh topic, to get a message when the
      daily cap on new diagrams is reached.
- [ ] Aikido: the packages behind the last findings (body-parser, @hono/node-server, raw-body)
      left with the MCP SDK 2 migration. Check the Aikido dashboard once to confirm it is clean.
- [ ] Delete the 8 merged branches still on GitHub and the old local ones.
- [ ] Optional: a read-only share link, so a diagram can be shown without giving edit rights.
- [ ] Optional: try a few conversations without mentioning Loops to see how often Claude offers
      a diagram on its own; tune the server instructions in `src/mcp/instructions.ts` if it
      rarely does.
- [ ] Optional: a GitHub Action that runs `mcp-publisher publish` when `server.json` changes.
