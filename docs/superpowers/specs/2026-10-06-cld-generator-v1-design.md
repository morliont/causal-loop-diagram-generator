# Causal Loop Diagram Generator — v1 Design

- **Date:** 2026-10-06
- **Status:** Draft for review
- **Scope:** v1 = plain language → diagram, plus a loop-aware editor

## 1. Purpose and scope

People who are not fluent in causal loop diagrams (CLDs) can still describe what they observe. v1 turns plain-language descriptions into a correct CLD through an ongoing conversation, and lets the user refine the same diagram by hand. Reinforcing (R) and balancing (B) loops are always detected and labelled by the app.

### In scope (v1)

- Chat-driven creation and incremental modification of a diagram (AI edits build on the existing diagram, including manual edits).
- Manual editing: variables, links (+/−), delays, link explanations, loop names.
- Automatic loop detection, R/B classification, stable loop numbering.
- Grid-based canvas with Loopy-style arc links, loop-aware placement and an n8n-style "Tidy up".
- Several diagrams per browser, PNG/SVG export, JSON export/import.
- Single shared access code; cost protection.

### Out of scope (later projects)

- AI coaching / unintended-consequence nudges (next project, builds on v1).
- System archetype detection, qualitative pulse simulation, presentation mode.
- User accounts, cloud storage, share links.
- Translated UI, mobile/touch editing, long-document ingestion (transcripts), text-based diagram syntax.

## 2. Decisions summary

| # | Decision | Choice |
|---|----------|--------|
| D1 | First project | Plain language → diagram + loop-aware editor |
| D2 | Audience / access | Owner + invited people, one shared access code, no accounts |
| D3 | Conversation model | Ongoing chat; every turn builds on the current diagram |
| D4 | Applying AI changes | Apply immediately, highlight, explain, one-step undo |
| D5 | Language | English UI; conversation and variable names follow the user's language |
| D6 | Notation | Variables, +/− links, delays (∥), auto R/B with editable loop names, per-link explanation |
| D7 | Layout | Positions are the user's; new elements placed around existing; "Tidy up" on demand |
| D8 | Persistence | Multiple diagrams in browser storage; PNG/SVG/JSON export; JSON import |
| D9 | AI integration | AI emits validated **edit commands** (not whole diagrams) |
| D10 | Stack | Next.js 16 (App Router, TypeScript) on Vercel; React Flow; Zustand; Tailwind + shadcn/ui; Vercel AI SDK + Anthropic |

## 3. Architecture

One Next.js app on Vercel. Almost all logic runs in the browser; the canvas is client-only.

### Server responsibilities

1. `POST /api/chat`: verifies the access cookie (inside the route — not only in `proxy.ts`), applies rate limits and token budget, enforces size caps, calls Claude with prompt caching and strict tool use, validates the returned edit batch against the submitted diagram, allows one semantic correction step, streams the reply, and logs token usage (never content).
2. Access: `/unlock` page + `POST /api/unlock`; `proxy.ts` only redirects unauthenticated page requests to `/unlock`.

### Modules

| Module | Responsibility | Depends on |
|---|---|---|
| `model` | Types, zod schemas (single source of truth), schema version + migrations | — |
| `analysis` | Loop enumeration (deterministic, capped), R/B, canonical loop keys, stable numbering | `model` |
| `commands` | Edit-command validation, atomic batch apply, change summary | `model`, `analysis` |
| `layout` | Grid snapping, placement of new variables, Tidy up, arc geometry, loop-marker placement | `model`, `analysis` |
| `store` | Diagram index, persistence (IndexedDB), snapshot undo/redo, autosave, multi-tab guard | `commands`, `layout` |
| `ai` | System prompt, compact diagram encoding, history trimming, chat route | `model`, `commands` |
| `export` | SVG/PNG renderer from model + layout geometry; JSON export/import | `model`, `layout` |
| `ui` | Canvas, chat panel, loop legend, drawer, toolbar, inspectors | all |
| `evals` | Eval cases + scoring script against the real model | `ai`, `analysis` |

`model`, `analysis`, `commands`, `layout` and `export` are pure TypeScript with no React or network dependencies.

### Cross-cutting rules

- Manual edits and AI edits go through the **same edit commands** (one validation path, one undo history, one highlight mechanism).
- The **diagram is the source of truth**; chat history is secondary context.
- The canvas is **locked for edits** while an AI reply is in flight (pan, zoom and loop hover remain available; undo is disabled).
- AI output, JSON imports and command inputs are validated against the **same zod schemas**.
- R/B type is **never decided by the AI** and what the UI shows is **always computed**. The stored `type` on a loop entry only records which numbering series (R or B) its number belongs to.

### Flow of one chat message

1. User sends a message → browser posts `{compact diagram, context, trimmed history, message}` to `/api/chat`.
2. Claude streams a short explanation and, optionally, one `applyEdits` tool call.
3. Server validates the batch against the submitted diagram; on semantic errors, returns them to Claude for one correction step; remaining invalid commands are dropped and reported.
4. Browser applies the batch, places new variables, recomputes loops — all as one undo step.
5. Canvas highlights changes; chat shows the AI text plus an app-generated change line.
6. Autosave.

## 4. Data model

```ts
Diagram {
  schemaVersion: 1
  id: string
  title: string
  context: string                 // short summary of what the user is investigating; AI-maintained, user-editable
  createdAt: string; updatedAt: string
  counters: { nextVariable: number; nextLink: number; nextR: number; nextB: number }
  variables: Record<VarId, {
    id: VarId                     // "v1", "v2", … never reused
    name: string                  // unique after normalisation
    description?: string
    position: { col: number; row: number }   // grid units
  }>
  links: Record<LinkId, {
    id: LinkId                    // "l1", "l2", … never reused
    from: VarId; to: VarId
    polarity: "+" | "-"
    delay: boolean
    explanation?: string
    bend?: number                 // relative to chord length; undefined = default (~0.2)
  }>
  loops: Record<LoopKey, {        // numbering and names only; type is computed
    number: number                // R/B number, e.g. 2 for "R2"
    type: "R" | "B"               // type at time of numbering, used to detect type flips
    name?: string
  }>
}

ChatLog (stored separately, per diagram): Array<{
  role: "user" | "assistant" | "app"
  text: string
  changeSetId?: string
  undone?: boolean
}>
```

### Invariants

- No self-links. At most one link per ordered pair (A→B and B→A may coexist).
- Variable names are unique after normalisation (trim, collapse whitespace, Unicode NFC, case-insensitive).
- IDs and loop numbers are never reused (counters only increase).
- **Loop key** = ordered list of variable IDs in the loop, rotated to start at the lowest ID (canonical form). Because there is at most one link per ordered pair, this identifies the loop uniquely.
- **Loop numbering:** a newly detected loop gets the next number of its type. If an existing loop's computed type changes (a sign flip), it gets the next number of the new type and keeps its name. Entries for loops that disappear are kept (bounded to 500 entries; oldest orphaned removed first), so a re-formed loop regains its number and name.
- Positions exist for every variable at rest: applying a batch and placing new variables happen in one step.

## 5. Edit commands

| Command | AI | User |
|---|---|---|
| `addVariable { tempId, name, description? }` | ✓ | ✓ |
| `updateVariable { variable, name?, description? }` | ✓ | ✓ |
| `removeVariable { variable }` (cascades to its links) | ✓ | ✓ |
| `addLink { from, to, polarity, delay?, explanation? }` | ✓ | ✓ |
| `updateLink { link, polarity?, delay?, explanation? }` | ✓ | ✓ |
| `removeLink { link }` | ✓ | ✓ |
| `nameLoop { loop: label \| VarId[], name }` | ✓ | ✓ |
| `setContext { text }` | ✓ | ✓ |
| `moveVariable { variable, position }` | — | ✓ |
| `setLinkBend { link, bend }` | — | ✓ |
| `setTitle { title }` | — | ✓ |

- `tempId` lets a batch create a variable and reference it in later commands of the same batch.
- `nameLoop` accepts an existing label (e.g. `"R1"`) or an ordered variable list (for loops created in the same batch); variable lists are canonicalised.
- Commands are validated sequentially; a command that depends on a rejected command is rejected too.
- A batch applies atomically as one undo step and returns a **change summary**: added/updated/removed IDs and loops created/broken/retyped (from a before/after loop diff).

### Undo/redo

- Snapshot-based (immutable diagram copies, structural sharing), max 100 steps, chat excluded.
- One AI batch, one manual command, or one completed drag = one step.
- Undoing an AI step marks its chat message `undone`; redo clears the mark.
- Undo history is in memory only (lost on reload) — accepted for v1.

## 6. AI conversation

### Request payload (compact)

```
CONTEXT: <diagram.context>
VARIABLES: v1 Support tickets | v2 Wait time | …
LINKS: l1 v1>v2 + | l3 v3>v4 - delay | …
LOOPS: R1 "Overload spiral": v1>v2>v3 | …
HISTORY: <last 6 turns; tool payloads removed; each turn truncated to 500 characters>
MESSAGE: <user message>
```

Positions, bends and existing explanations are not sent. The exact encoding (compact vs JSON) is decided by evals (§11).

### System prompt (cached)

- CLD rules: neutral, measurable variable names ("Wait time", not "Longer waits"); + = same direction, − = opposite direction; mark delays; reuse existing variables instead of near-duplicates.
- Behaviour: first draft focuses on 1–3 core loops and ≤ ~12 variables; ask rather than guess when ambiguous; reply in the user's language; explanations 1–3 sentences; trust the diagram over the history; never state R/B classification — the app does that.
- 2–3 worked examples (description → edit commands).

### Tool

- One tool, `applyEdits { commands: Command[] }`, with **strict tool use** (schema-guaranteed format). The schema must stay within the JSON Schema subset strict mode supports.
- The model may reply without calling the tool (e.g. to ask a clarifying question).
- Step limit: at most 2 steps (initial + one correction after semantic validation errors).

### App-generated change line

Shown under each AI message, computed from the change summary, e.g. *"New loop: B2 'Capacity strain' (balancing) · 2 variables and 3 links added"*. The AI text never carries loop labels for new loops.

### Model

Default: Claude Sonnet 5.5 via the AI SDK Anthropic provider. Claude Haiku 4.5 is evaluated as a cheaper option; the evals decide. No AI Gateway in v1. Current model IDs and pricing are confirmed with the `claude-api` skill at implementation time.

### Limits

| Limit | Value |
|---|---|
| Message length | 4,000 characters |
| Diagram size | 60 variables, 150 links |
| Chat history sent | last 6 turns + `context` |
| Output tokens | 2,000 per step (tuned with evals) |
| Steps per turn | 2 |

### Failure behaviour

- Timeout, model overloaded, or rate/budget limit reached: nothing applied, canvas unlocks, chat shows a short error with Retry.
- Interrupted stream: edits only arrive as a complete batch, so a partial reply never changes the diagram.
- Client disconnect aborts the upstream model call.

## 7. Editor and layout

### Screen layout (≥ 1024 px wide)

```
┌──┬──────────────────┬───────────────────────────────────────┐
│≡ │  Chat            │ Title · Undo Redo · Tidy up · Export ▾│
│  │                  ├───────────────────────────────────────┤
│D │  conversation,   │                              ┌──────┐ │
│r │  change lines    │        canvas (grid)         │Loops │ │
│a │                  │                              │legend│ │
│w │                  │                              └──────┘ │
│  │  [ message box ] │                                       │
└──┴──────────────────┴───────────────────────────────────────┘
```

- **Drawer** (left strip): diagram list with new, rename, duplicate, delete, import. Closed by default; slides over the chat panel.
- **Chat panel:** resizable (min 320 px, width remembered). Empty diagram shows "Describe what you're observing…" with 2–3 example prompts; clicking an example fills the input without sending.
- **Toolbar** above the canvas. **Loop legend** is a collapsible panel on the canvas's right edge.
- Narrower than 1024 px: a message explaining v1 targets desktop/laptop.

### Canvas interactions

- **Variables:** rounded text boxes snapped to the grid; names wrap at a maximum width. Double-click empty canvas → new variable in inline-edit mode (empty/Escape cancels; duplicate name shows inline error). Double-click a label to rename.
- **Links:** hovering a variable shows a connector dot; drag the dot to another variable to create a link (default +). Dragging the box body moves the variable. Self-links and duplicate links are refused with an inline message.
- **Link inspector** (on selection): polarity, delay toggle, explanation. Clicking the polarity sign toggles +/−.
- **Link geometry:** circular arcs attached to the box boundary; bend relative to chord length (default ~0.2), all links curving the same way by default so A→B / B→A separate. Polarity sign near the arrowhead (always a symbol, never colour alone); delay mark ∥ at the midpoint. Bend handle appears only when the link is selected, on top of the delay mark.
- **Loops:** marker "R1 ⟳" at the loop's centroid; marker rotation direction computed from geometry; overlapping markers are offset. Hovering/clicking a loop (marker or legend) highlights its links and dims the rest. Partial analysis (cap hit) is indicated in the legend.
- **AI changes:** added/changed elements glow for a few seconds; removed elements fade out; the view pans to changes off screen.
- **Locked state** during AI replies: subtle overlay; pan/zoom/hover allowed.
- **Keyboard:** Delete, Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z, Escape.
- **View:** zoom controls; fit-to-view after the first draft and after Tidy up.
- **Motion:** honour `prefers-reduced-motion` (no animations, no glow pulsing).

### Layout module

- **First draft** (AI fills an empty diagram): full Tidy up.
- **New variables in an existing diagram:** score candidate positions near connected variables on distance, bounding-box overlap and link crossings; deterministic; existing elements never move.
- **Tidy up:** loop-aware layout (algorithm chosen by the layout spike, §12), snapped to the grid, bends reset to default, animated, one undo step.

## 8. Storage, export and import

- **IndexedDB** via `idb-keyval`: `index` (id, title, updatedAt), `diagram:{id}`, `chat:{id}`.
- **Autosave:** debounced ~500 ms after changes and on `pagehide`.
- **Migrations:** every load and import passes through versioned migrations.
- **Multi-tab guard:** BroadcastChannel; a diagram already open in another tab opens read-only with a notice.
- **Durability:** request `navigator.storage.persist()`; ship a web app manifest so the app can be installed (Dock/home screen), which exempts it from Safari's 7-day storage eviction. Banner when a changed diagram hasn't been exported for 7 days.
- **Export:**
  - SVG and PNG (2×) rendered by `export` from the model with the same arc geometry as the canvas — not a DOM screenshot. Includes loop markers; legend optional; never selection or UI chrome.
  - JSON: `{ format: "cld-diagram", schemaVersion, diagram, chat }`.
- **Import:** schema-validated and migrated; always creates a new diagram (new ID, title suffixed "(imported)").

## 9. Access, cost protection, security and privacy

### Access

- `ACCESS_CODE` env var. `/unlock` compares in constant time and sets a signed, `HttpOnly`, `Secure`, `SameSite=Lax` cookie valid 30 days.
- The cookie embeds a fingerprint of the current code: changing `ACCESS_CODE` invalidates all cookies.
- Every API route verifies the cookie itself; `proxy.ts` only redirects page requests.

### Cost protection (OWASP LLM10: unbounded consumption)

- Upstash Redis rate limits: 5 unlock attempts/minute/IP; 30 chat messages/hour per visitor (keyed by cookie + IP). Values are environment variables.
- **Global daily token budget** (`DAILY_TOKEN_BUDGET`, default 1,000,000 tokens; atomic counter in Redis); requests beyond it are refused with a friendly message.
- Input, diagram-size, output-token and step caps (§6).
- Monthly spending limit in the Anthropic console.
- Preview deployments: Vercel Deployment Protection enabled; separate Anthropic key with a low spending limit.

### Security

- Strict TypeScript; all external input (requests, imports, model output) validated with zod.
- Chat text rendered as plain text or sanitised Markdown — never raw HTML.
- Security headers: Content-Security-Policy, `frame-ancestors 'none'`, `X-Content-Type-Options`, `Referrer-Policy`.
- Secrets only in Vercel environment variables (separate for preview and production); Anthropic key server-side only.
- Supply chain: committed lockfile; pnpm with install scripts blocked by default and a minimum release age for new versions; Dependabot or Renovate.
- Prompt injection: the model has no side-effecting tools beyond editing the requester's own diagram; impact is limited to that diagram. Accepted for v1.

### Privacy

- The unlock page states that descriptions are processed by Anthropic, retained up to 30 days and not used for training.
- Logs contain token counts, timings and error codes — never message or diagram content.
- Diagrams are stored only in the user's browser.

## 10. Error handling

| Situation | Behaviour |
|---|---|
| AI error / timeout / limit | Nothing applied; canvas unlocks; error + Retry in chat |
| Invalid AI commands after correction | Valid ones applied; invalid ones listed in the change line |
| IndexedDB unavailable or full | Persistent warning: "changes can't be saved — export to keep your work" |
| Corrupt stored record | Skipped and reported; rest of the list loads |
| Invalid import | Message stating what is wrong; nothing created |
| Loop analysis cap (200 loops or ~50 ms) | Partial-analysis notice; unnumbered loops not shown |
| Canvas crash | Error boundary: reload last saved state or export it |
| Browser errors | Reported to Sentry (free plan), no diagram content |

## 11. Testing and evaluation

- **Unit (Vitest, test-first):** `analysis` (loop finding, cap, canonical keys, R/B, numbering stability, re-formed loops), `commands` (each command, validation, `tempId`, cascades, change summary), `layout` (determinism, no overlaps), migrations, compact AI encoding, export geometry.
- **Property-based (fast-check):** a loop is B ⇔ odd number of − links; canonical key independent of starting point; apply-then-undo is identity; numbering never reuses numbers.
- **Contract test:** the AI tool schema, import schema and command schema are derived from the same zod definitions.
- **E2E (Playwright, few flow tests, recorded AI responses):** unlock → describe → diagram with loops → manual edit → undo → export/import round trip.
- **Evals (manual run, real model, not in CI):** 15–20 descriptions (partly from Meadows' *Thinking in Systems*) with expected variables (with accepted synonyms), links, signs, delays and loops. Metrics: valid-batch rate, variable/link/loop recovery, sign and delay accuracy, tokens and cost per case. Compares: Sonnet 5.5 vs Haiku 4.5; single-stage vs two-stage first draft; compact vs JSON encoding.
- **CI (GitHub Actions on every PR):** typecheck, lint, unit, property and E2E tests. Vercel preview per PR.
- **Accessibility:** WCAG 2.2 AA for all non-canvas UI.

## 12. Delivery order

1. **Layout spike (throwaway):** compare candidate Tidy-up approaches (ELK stress/force, d3-force with loop grouping, loop-aware circular per strongly connected component) on 4–5 representative diagrams; pick one. Output: recommendation + screenshots.
2. **Implementation plan** (writing-plans), using the spike result.
3. Implementation, test-first, in the module order: `model` → `analysis` → `commands` → `layout` → `store` → `export` → `ui` → `ai` → `evals`.

## Appendix A — Tooling

pnpm · Next.js 16 · React · TypeScript (strict) · Tailwind CSS · shadcn/ui · @xyflow/react · Zustand · zod · Vercel AI SDK (`@ai-sdk/anthropic`) · idb-keyval · @upstash/ratelimit + @upstash/redis · Vitest · fast-check · Playwright · ESLint · Prettier · Sentry.

## Appendix B — Decisions and sources

| Topic | Decision | Source |
|---|---|---|
| Request interception | Use `proxy.ts` (Next.js 16 rename); auth also verified in route handlers | [Next.js 16](https://nextjs.org/blog/next-16); CVE-2025-29927 |
| Safari storage | 7-day eviction of script-writable storage; mitigate with persist(), installability, export reminders | [qnotepad, 2026](https://qnotepad.com/blog/indexeddb-storage-limits-safari-firefox-chrome) |
| Cost risk | Treat as OWASP LLM10 unbounded consumption | [OWASP Top 10 for LLMs 2025](https://owasp.github.io/www-project-top-10-for-large-language-model-applications/assets/PDF/OWASP-Top-10-for-LLMs-v2025.pdf) |
| AI output format | Strict tool use (schema-guaranteed) | [Claude structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs) |
| AI SDK | Tool calling with step limits; Anthropic prompt caching | [AI SDK tool calling](https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling), [Anthropic provider](https://ai-sdk.dev/providers/ai-sdk-providers/anthropic) |
| Function duration | Default 300 s is ample | [Vercel Fluid compute](https://vercel.com/docs/fluid-compute) |
| Data handling | API data not used for training; 30-day retention | [Claude API data retention](https://www.getvoibe.com/resources/claude-api-data-retention/) |
| Hosting plan | Hobby is non-commercial only; Pro needed once commercial | [Vercel Hobby plan](https://vercel.com/docs/plans/hobby) |
| AI quality approach | Evaluate two-stage prompting and encoding; use recovery/sign/delay metrics | [LLM CLD generation, 2025](https://www.alphaxiv.org/abs/2503.21798) |
| Link drawing | Loopy-style arcs (single bend parameter) | [ncase/loopy](https://github.com/ncase/loopy) |
| Canvas | React Flow custom floating edges | [React Flow floating edges](https://reactflow.dev/examples/edges/floating-edges) |
