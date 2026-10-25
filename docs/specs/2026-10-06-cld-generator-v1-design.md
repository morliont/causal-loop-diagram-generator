# Causal Loop Diagram Generator — v1 Design

- **Date:** 2026-10-06
- **Status:** Approved (revision 3: layout spike result folded in)
- **Scope:** v1 = plain language → diagram, plus a loop-aware editor

## 1. Purpose and scope

People who are not fluent in causal loop diagrams (CLDs) can still describe what they observe. v1 turns plain-language descriptions into a correct CLD through an ongoing conversation, and lets the user refine the same diagram by hand. Reinforcing (R) and balancing (B) loops are always detected and labelled by the app.

### In scope (v1)

- Chat-driven creation and incremental modification of a diagram (AI edits build on the existing diagram, including manual edits).
- Manual editing: variables (name, description), links (+/−), delays, link explanations, loop names and stories.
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

| #   | Decision            | Choice                                                                                                                                                                                                                                                    |
| --- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | First project       | Plain language → diagram + loop-aware editor                                                                                                                                                                                                              |
| D2  | Audience / access   | Owner + invited people, one shared access code, no accounts. _Amended 2026-10-24: the site is open to everyone with no code; see the [chat connector design](2026-10-24-chat-connector-design.md)._                                                       |
| D3  | Conversation model  | Ongoing chat; every turn builds on the current diagram                                                                                                                                                                                                    |
| D4  | Applying AI changes | Apply immediately, highlight, explain, one-step undo                                                                                                                                                                                                      |
| D5  | Language            | English UI; conversation and variable names follow the user's language                                                                                                                                                                                    |
| D6  | Notation            | Variables, +/− links, delays (∥), auto R/B with editable loop names, per-link explanation                                                                                                                                                                 |
| D7  | Layout              | Positions are the user's; new elements placed around existing; "Tidy up" on demand                                                                                                                                                                        |
| D8  | Persistence         | Multiple diagrams in browser storage; PNG/SVG/JSON export; JSON import. _Amended 2026-10-24: diagrams made through the Claude connector are also stored on the server for 90 days; see the [chat connector design](2026-10-24-chat-connector-design.md)._ |
| D9  | AI integration      | AI emits validated **edit commands** (not whole diagrams)                                                                                                                                                                                                 |
| D10 | Stack               | Next.js 16 (App Router, TypeScript) on Vercel; React Flow; Zustand; Tailwind + shadcn/ui; Vercel AI SDK + Anthropic                                                                                                                                       |

## 3. Architecture

One Next.js app on Vercel. Almost all logic runs in the browser; the canvas is client-only.

### Server responsibilities

1. `POST /api/chat` (§6): verifies the access cookie inside the route, applies rate limits and the token budget, validates the request against the domain schema and caps, builds the model prompt, calls Claude, validates the returned edit batch, allows one correction call, streams the reply, and logs usage (never content).
2. `POST /api/unlock` (§9): checks the access code and issues the cookie.
3. `proxy.ts`: only redirects unauthenticated **page** requests to `/unlock`. Its matcher excludes `/api/*`, `/unlock`, `/_next/*` and static files. It is never the only access check.

### Modules

| Module     | Responsibility                                                                                       | Depends on                      |
| ---------- | ---------------------------------------------------------------------------------------------------- | ------------------------------- |
| `model`    | Types, domain zod schemas (single source of truth), caps, normalisation, schema version + migrations | —                               |
| `analysis` | Loop enumeration (deterministic, capped), R/B, canonical loop keys, numbering                        | `model`                         |
| `commands` | Edit-command validation, batch apply, change summary                                                 | `model`, `analysis`             |
| `layout`   | Grid, placement of new variables, Tidy up, arc geometry, loop-marker placement                       | `model`, `analysis`             |
| `store`    | Diagram index, persistence (IndexedDB), undo/redo, autosave, tab ownership                           | `commands`, `layout`            |
| `ai`       | Wire schema for the tool, prompt building and encoding, history trimming, chat route, budget         | `model`, `analysis`, `commands` |
| `export`   | SVG/PNG renderer from model + layout geometry; JSON export/import                                    | `model`, `layout`               |
| `ui`       | Canvas, chat panel, loop legend, drawer, toolbar, inspectors                                         | all                             |
| `evals`    | Eval cases + scoring script against the real model                                                   | `ai`, `analysis`                |

`model`, `analysis`, `commands`, `layout` and `export` are pure TypeScript with no React or network dependencies, so the server can run `analysis` and `commands` too.

### Cross-cutting rules

- Manual edits and AI edits go through the **same edit commands** (one validation path, one undo history, one highlight mechanism).
- The **diagram is the source of truth**; chat history is secondary context.
- While an AI reply is in flight the diagram is **locked for edits**: pan, zoom and loop hover remain available; undo/redo and switching diagrams are disabled; a **Stop** button aborts the request (nothing is applied).
- **Domain validation** (`model` + `commands`) is the authority for every input: AI output, JSON imports, requests and manual commands. The AI tool's wire schema is a looser shape check only (§6).
- What the UI shows as R or B is **always computed** from link polarities; the AI never decides it.

### Flow of one chat message

1. User sends a message → browser posts `{ diagram, chat history, message }` as JSON to `/api/chat`.
2. Server validates the request, runs `analysis`, builds the prompt (§6) and calls Claude.
3. Claude streams a short explanation and, optionally, one `applyEdits` tool call.
4. Server validates the batch against the submitted diagram. On errors it makes one correction call (§6). It then sends the final validated batch to the browser.
5. Browser applies the batch, places new variables and recomputes loops, all as one undo step.
6. Canvas highlights changes; chat shows the AI text plus an app-generated change line (§6).
7. Autosave.

## 4. Data model

```ts
type VarId = `v${number}`        // "v1", "v2", … never reused
type LinkId = `l${number}`       // "l1", "l2", … never reused
type LoopKey = string            // canonical, e.g. "v2>v5>v9" (see invariants)

Diagram {
  schemaVersion: 1
  id: string                     // UUID
  title: string                  // ≤ 80 chars; default "Untitled diagram"
  titleSetByUser: boolean
  context: string                // ≤ 1,000 chars; summary of what the user is investigating
  createdAt: string; updatedAt: string     // ISO 8601
  counters: { nextVariable: number; nextLink: number; nextR: number; nextB: number }
  variables: Record<VarId, {
    id: VarId
    name: string                 // 1–80 chars; unique after normalisation
    description?: string         // ≤ 500 chars
    position: { col: number; row: number }  // top-left grid cell
  }>
  links: Record<LinkId, {
    id: LinkId
    from: VarId; to: VarId
    polarity: "+" | "-"
    delay: boolean
    explanation?: string         // ≤ 500 chars
    bend?: number                // relative to chord length, −1…1; absent = default 0.2
  }>
  loops: Record<LoopKey, {
    numbers: { R?: number; B?: number }   // number assigned per type, kept for life
    name?: string                         // ≤ 80 chars
    description?: { R?: string; B?: string }  // ≤ 500 chars each; the loop's story per type;
                                          // only the current type's story is shown (like numbers)
  }>
}

ChatEntry {                       // stored separately per diagram; max 500 entries (oldest dropped)
  id: string                      // UUID
  ts: string                      // ISO 8601
  role: "user" | "assistant" | "app"
  text: string
  changeSetId?: string            // links an assistant/app entry to the batch it produced
  undone?: boolean
}
```

### Caps (enforced by `model`/`commands` for every source)

| Item                            | Cap              |
| ------------------------------- | ---------------- |
| Variables per diagram           | 60               |
| Links per diagram               | 150              |
| Variable name, loop name, title | 80 characters    |
| Description, explanation        | 500 characters   |
| Context                         | 1,000 characters |
| Chat message                    | 4,000 characters |
| Request body to `/api/chat`     | 64 KB            |

`addVariable` and `addLink` beyond a cap are rejected, whether from the AI or the user. Imports exceeding any cap are rejected with a message. The server rejects requests that exceed any cap.

### Invariants

- No self-links. At most one link per ordered pair (A→B and B→A may coexist).
- **Name normalisation:** trim, collapse internal whitespace, Unicode NFC, case-insensitive comparison. Names are unique after normalisation.
- IDs and loop numbers are never reused (counters only increase).
- **Loop key:** the ordered variable IDs of the loop, rotated to start at the ID with the lowest **numeric** suffix (so `v2` < `v10`), joined with `>`. With at most one link per ordered pair, this identifies a loop uniquely.
- **Loop type:** R if the loop has an even number of − links, B if odd.
- **Loop numbering:** when a loop is detected with type T and its entry has no `numbers[T]`, it gets `counters.nextT` (then incremented). A loop's label is its current type plus `numbers[current type]`. A sign flip therefore changes R2 → B3, and flipping back restores R2. Names are kept across flips.
- **Orphaned entries:** entries for loops that no longer exist are kept, so a re-formed loop regains its numbers and name. At most 500 entries; beyond that, orphaned entries are removed oldest-first.
- Every variable has a position at rest: applying a batch and placing new variables happen in one step.

### Loop analysis cap

Enumeration is deterministic: an ordered depth-first search that finds each loop exactly once, starting from its lowest-numbered variable, visiting variables and outgoing links in numeric ID order. It stops after **200 loops or 100,000 search steps**, whichever comes first; it never uses a time limit. When stopped early the diagram is marked "partially analysed"; only enumerated loops are numbered and shown.

## 5. Edit commands

| Command                                                      | AI                                       | User                      |
| ------------------------------------------------------------ | ---------------------------------------- | ------------------------- |
| `addVariable { tempId?, name, description? }`                | ✓ (tempId required)                      | ✓                         |
| `updateVariable { variable, name?, description? }`           | ✓                                        | ✓                         |
| `removeVariable { variable }` (also removes its links)       | ✓                                        | ✓                         |
| `addLink { from, to, polarity, delay?, explanation? }`       | ✓                                        | ✓                         |
| `updateLink { link, polarity?, delay?, explanation? }`       | ✓                                        | ✓                         |
| `removeLink { link }`                                        | ✓                                        | ✓                         |
| `updateLoop { loop: label \| VarId[], name?, description? }` | ✓                                        | ✓                         |
| `setContext { text }`                                        | ✓                                        | ✓                         |
| `setTitle { title }`                                         | ✓ (only while `titleSetByUser` is false) | ✓ (sets `titleSetByUser`) |
| `moveVariable { variable, position }`                        | —                                        | ✓                         |
| `setLinkBend { link, bend }`                                 | —                                        | ✓                         |

### Validation rules

- Commands are validated **in order**, each against the state produced by the commands before it.
- **tempId:** must match `^t[1-9]\d*$`, be unique in the batch, and be defined (by its `addVariable`) before any command that references it. Anywhere a `VarId` is accepted, a tempId defined earlier in the batch is accepted too.
- **Names:** a name that duplicates an existing name after normalisation is rejected. The error tells the AI which existing variable to use (e.g. "name exists as v4").
- **`updateLoop`** needs a name or a description; an empty text clears it. Loop updates are applied after the rest of the batch, so the story is filed under the loop's type at the end of the batch (a label still refers to the loop before the batch). A loop the batch breaks can be renamed but not described. An entry left with no numbers, name or story is removed.
- **Loop labels** in `updateLoop` (e.g. `"R1"`) resolve against the loops as they were **before the batch**. Unknown labels and labels of orphaned loops are rejected.
- **Variable lists** in `updateLoop` are canonicalised and checked after the rest of the batch: every consecutive pair (and last → first) must be linked. This also works for loops beyond the analysis cap; their entry is created on naming.
- **Removing a variable** removes its links; loops through it become orphaned (names kept, §4) and are reported as broken.
- A command **depends on** a rejected command if it references a tempId created by it. Links created in the same batch cannot be referenced by later commands in that batch. Dependent commands are rejected too.

### Applying a batch

- **Manual commands:** all-or-nothing (a manual action is one command or a small fixed group).
- **AI batches:** the valid subset is applied; rejected commands are reported in the change line.
- Either way, a batch is **one commit and one undo step**, and returns a **change summary**: added, updated and removed IDs, plus loops created, broken, retyped, named and described (from a before/after loop diff).

### Undo/redo

- Snapshot-based (immutable diagram copies), max 100 steps, chat excluded.
- One AI batch, one manual command, or one completed drag = one step.
- Undoing an AI step marks its chat entries (`changeSetId`) as `undone`; redo clears the mark.
  - Each undo step stores the diagram, its source (`user`/`ai`), the AI's `changeSetId` and the batch's change summary (for highlights).
  - A chat entry shows as undone while its change set is in the redo part of the history. When a new edit clears redo, those change sets are undone for good: the editor lists them (`discarded`) and the chat stores the `undone` mark, because history is not saved and a reload must not revive or lose the mark. Steps that fall off the 100-step limit are still applied, not undone.
  - Locking names the change set the reply will produce. While locked, manual edits, undo and redo are ignored by the editor state itself (not only by disabled buttons), and only that change set's batch is applied; a reply arriving after Stop is dropped.
- History is per tab, in memory only, and cleared when switching diagrams or reloading. Accepted for v1.

## 6. AI conversation

### Request (browser → `/api/chat`)

```ts
{ diagram: Diagram, chat: ChatEntry[] /* entries of the last 6 exchanges, max 24 */, message: string }
```

The server validates this against the domain schema and caps, runs `analysis`, and builds the prompt. The browser never builds prompt text.

### Prompt sent to Claude

Built by the server:

```
CONTEXT: <diagram.context>
VARIABLES: v1 Support tickets | v2 Wait time | …
LINKS: l1 v1>v2 + | l3 v3>v4 - delay | …
LOOPS: R1 "Overload spiral": v1>v2>v3 | …
HISTORY: <see below>
MESSAGE: <user message>
```

- Not sent: positions, bends, variable descriptions, link explanations, orphaned loops. Because the model cannot see existing texts, it writes a description or explanation only for elements it adds, and an explanation for every link whose sign it changes. When an AI `updateLink` changes the polarity without a new explanation, the app removes the old explanation: it gave the reason for the old direction.
- **History:** the last **6 exchanges** (one exchange = a user message and everything that followed it). Assistant text and app change lines are included; tool payloads are removed; each entry is truncated to 500 characters; undone entries are suffixed "(undone by user)". Error messages are not stored and never sent.
- The encoding above is the starting point. The evals (§11) compare it with JSON; the winner is used.

### System prompt (cached)

- CLD rules: neutral, measurable variable names ("Wait time", not "Longer waits"); + = same direction, − = opposite direction; mark delays; reuse existing variables instead of near-duplicates.
- Behaviour:
  - First draft focuses on 1–3 core loops and at most about 12 variables.
  - Ask rather than guess when ambiguous.
  - Reply in the user's language; explanation of 1–3 sentences **before** the tool call.
  - Trust the diagram over the history.
  - Do not state whether loops are reinforcing or balancing, and do not name loop labels for new loops (the app's change line does this).
  - Set the title on the first draft.
  - Give every new variable a one-sentence `description` (what it measures, e.g. "How happy customers are with the service"), every new link a one-sentence `explanation` of **why** the cause affects the effect (the mechanism, e.g. "Unhappy customers look for alternatives and cancel"), and every loop it names a one-sentence `description`: the loop's story (e.g. "When waits grow, agents burn out and leave, so waits grow even more"). Never describe the direction in words: the app states it from the sign (§7), so a wrong "negative effect" phrasing cannot contradict the diagram. When a loop changes type, its old story is hidden (§7); write a new one for loops whose type the batch changes.
- 2–3 worked examples (description → edit commands).
- The system prompt plus examples must exceed the model's minimum cacheable length so prompt caching applies; check this at implementation time.

### Tool and correction flow

- One tool, `applyEdits { commands }`, sent with **strict tool use**. It has **no server-side `execute`**: the server inspects the tool call itself.
- **Wire schema** (what strict mode sees): `commands` is an array whose items are an `anyOf` of one object per command type, each with `op` as a constant and `additionalProperties: false`. No length, count or numeric constraints (strict mode does not support them). Optional fields are omitted rather than nullable, to stay within strict mode's limits on optional and union parameters.
- **Turn sequence:**
  1. Call 1. If Claude replies without a tool call, the turn ends.
  2. If it calls `applyEdits`, the server runs domain validation. If everything is valid, the turn ends.
  3. If anything is invalid: call 2, returning the errors as the tool result and asking for a **complete replacement batch**. Domain validation runs again; the valid subset of this second batch is applied, the rest is reported.
  4. Never more than 2 model calls per turn.
- If a call stops because it reached the output-token limit while writing the tool call, the turn fails: nothing is applied and the chat offers Retry.

### Stream to the browser

AI SDK UI message stream:

- **Text parts:** Claude's explanation, streamed live. Text from call 2, if any, is appended.
- **One `data-batch` part** `{ commands, rejected }`, sent only after final validation.
- **One `data-error` part** on failure.

The browser applies changes **only** when it receives `data-batch`. Stream ends without it → nothing changes.

### App-generated change line

Stored as a `ChatEntry` with role `app` under each AI reply that changed something. Built from the change summary. Templates:

- New loop: _"New loop: B2 'Capacity strain' (balancing)"_
- Retyped loop: _"R2 → B3 'Word of mouth' (now balancing)"_
- Broken loop: _"Loop R1 'Overload spiral' broken"_
- Counts: _"2 variables and 3 links added · 1 link changed"_
- Rejected: _"2 changes could not be applied: <short reasons>"_

The change line is authoritative; the AI is instructed not to state loop labels or types.

### Text suggestions

Fills gaps that manual editing leaves: a variable without a description, a link without an explanation, a loop without a story for its current type. Texts for elements the conversation creates come from the main model (system prompt above), which knows the user's situation; suggestions are only for the rest.

- **Trigger:** a **Suggest** button beside an empty Description, Why? or Story field in the inspector (§7). Never automatic. Disabled while an AI reply is in flight.
- **Endpoint:** `POST /api/suggest`, behind the same access check, request caps (§4) and daily token budget as chat, with its own rate limit (§9). Request: element kind and id, plus the diagram.
- **Prompt (built by the server):** `CONTEXT`, the element and its neighbourhood (variable names; for a link its cause and effect, for a loop its variables), the generated sign reading or loop walk (§7) so the model never has to work out directions, and the existing descriptions and explanations of the element's links. The rules match the system prompt: one or two sentences, the mechanism or the story, no direction words, in the language of the diagram.
- **Model:** a small model (`SUGGEST_MODEL`, default Claude Haiku 4.5), one call, no tools, at most 150 output tokens, plain text capped at 500 characters.
- **Result:** placed in the field as an unsaved draft, labelled "Suggested — edit it or press Enter to keep". Escape or leaving it unchanged and closing discards it. Nothing is saved without the user's action; keeping it is a normal edit (one command, one undo step).
- **Caching:** the saved text is the cache: it stays until the user changes it, and loop stories are kept per type (§4), so a story returns when a loop flips back. No server-side cache; pressing Suggest again asks again.
- **Errors:** an inline message under the field; limit and budget refusals use the same wording as chat.
- **Delivery:** with the AI conversation (Plan 3).

### Model

Default: Claude Sonnet 5.5 via the AI SDK Anthropic provider. Claude Haiku 4.5 is evaluated as a cheaper option; the evals decide. No AI Gateway in v1. Current model IDs and pricing are confirmed with the `claude-api` skill at implementation time.

### Limits per turn

| Limit                  | Value                    |
| ---------------------- | ------------------------ |
| Output tokens per call | 4,000 (tuned with evals) |
| Model calls per turn   | 2                        |
| Request caps           | §4                       |

### Failure behaviour

| Situation                                                         | Behaviour                                                             |
| ----------------------------------------------------------------- | --------------------------------------------------------------------- |
| Timeout, model overloaded, output limit hit, rate or budget limit | Nothing applied; diagram unlocks; chat shows a short error with Retry |
| Stream interrupted or Stop pressed                                | Nothing applied (no `data-batch` received)                            |
| Browser disconnects                                               | Server aborts the model call                                          |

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

- **Drawer** (left strip): diagram list with new, rename, duplicate, delete, import. Closed by default; slides over the chat panel. **Duplicate** copies the diagram and its chat, titled "<title> (copy)".
  - _First part (built):_ a **Diagrams** menu in the header with **New diagram** and the saved diagrams, newest first (title and when last saved). The title is edited in place in the header (Enter or leaving the field saves it, one undo step; Escape reverts; empty is not saved). A new diagram starts blank with a hint ("Double-click anywhere to add your first variable…") and is only saved once it changes, so trying New leaves no clutter. Switching saves the open diagram first and stops, with a message in the menu, if that save fails or the chosen diagram cannot be read (no fallback); the old diagram's tab lock is released only after its editor closed and started its last save; undo history is cleared (§5); disabled while an AI reply is in flight. A blank new diagram shows "Not saved yet" until its first change. On load the app reopens this tab's diagram (session storage, survives a reload), else the one last opened by an owning tab in this browser (local storage), else the most recent. Each stored diagram in the menu has **Duplicate** (saves "<title> (copy)" and opens it) and **Delete** (asks first; afterwards "Deleted … Undo" saves it back). A diagram open in another tab cannot be deleted. Deleting the open diagram moves to the most recent other one (or a blank one) and keeps the menu open with the Undo message. The full drawer and import follow with the chat panel (backlog).
- **Chat panel:** resizable (min 320 px, width remembered in local storage). Empty diagram shows "Describe what you're observing…" with 2–3 example prompts; clicking an example fills the input without sending. During a reply the send button becomes **Stop**.
- **Toolbar** above the canvas. **Loop legend** is a collapsible panel on the canvas's right edge.
- Narrower than 1024 px: a message explaining v1 targets desktop/laptop.

### Grid and boxes

- Grid cell: 24 × 24 px at 100% zoom.
- Variable box: 1 row tall per line of text plus padding (2–4 rows); width = text width rounded up to whole cells, min 4 and max 10 cells; names wrap within the max width (max 3 lines, then ellipsis with full name on hover).
- `position` is the box's top-left cell. **Overlap rule:** two boxes, each expanded by a 1-cell margin, must not intersect. Placement and Tidy up guarantee this; manual drags may break it (the user's choice).

### Canvas interactions

- **Variables:** double-click empty canvas → new variable in inline-edit mode (empty or Escape cancels; duplicate name shows an inline error). Double-click a label to rename.
- **Links:** hovering a variable shows a connector dot; dragging the dot to another variable creates a link (default +). Dragging the box body moves the variable. Self-links and duplicate links are refused with an inline message.
- **Selection:** clicking a box, a link or its sign, or a loop (marker or legend entry) selects it; a selected loop stays highlighted (one element at a time); clicking empty canvas or pressing Escape clears the selection.
- **Inspector** (on selection): a panel at the canvas's top-right; while it is open it replaces the loop legend, which returns when the selection is cleared.
  - Variable: name and description.
  - Link: "<cause> → <effect>", polarity (+/−), delay toggle, explanation, and the **sign reading** below.
  - Loop: label, type, the **loop walk** below, name and story. Clicking the selected loop's marker or legend entry again closes the inspector.
  - Text fields commit on Enter (Shift+Enter adds a line break in the description and explanation) or when the field loses focus; Escape restores the previous text. An invalid edit stays in the field with its message; if the selection changes before it is fixed, it is discarded. Each committed change is one command and one undo step. An invalid name (empty, duplicate, too long) shows an inline error and is not committed.
  - Clicking the sign of the **selected** link on the canvas also toggles +/− (the first click only selects; a double-click never toggles).
  - Empty Description, Why? and Story fields offer **Suggest** (§6, Text suggestions).
- **Sign reading:** generated from the link, never typed, so it is always correct: + "Same direction: when <cause> rises, <effect> rises; when it falls, <effect> falls." − "Opposite direction: when <cause> rises, <effect> falls; when it falls, <effect> rises." With a delay: "… — after a delay." It is shown in the inspector and in the link's hover card, above the explanation, so the free text only has to give the reason.
- **Loop walk:** generated like the sign reading, never typed: a rise in the loop's first variable followed around the loop, flipping at every − link.
  - **Inspector:** a verdict in plain words, "If <first> rises, it rises even further." (R) or "If <first> rises, it eventually falls again." (B), then "This loop reinforces itself." / "This loop balances itself." plus a sentence about delayed links if any. Below it, a "Walk through the loop" list, open by default and collapsible: one numbered line per variable ("Wait time rises ↑", with ", after a delay" when the link into it is delayed), ending with the numbered step "Back to <first>: rises/falls" (n+1 for a loop of n variables). Rises/falls are words; arrows are decoration. No generated "more/fewer" phrasing (it reads badly around names in other languages).
  - **Canvas:** no extra marks. The selected loop is highlighted and the rest dimmed (as for any loop selection); step badges on the boxes were tried and dropped as too noisy. Hovering or focusing a step in the list (each step is focusable) outlines that box and the link leading into it, until the pointer or focus leaves.
  - Each type has its own story: a story written for the other type is hidden while the loop has this type, and shown again when it flips back. Uncommitted text in the Story field is discarded if the loop changes type while editing.
- **Reveal on select:** when a selection opens the inspector, and the selected box, link (its two boxes) or loop (its boxes) would be covered by the panel or lie outside the view, the view pans to show it in the free area (zooming out only if needed; no animation with reduced motion).
- **Hover cards:** hovering a box shows its full name and description; hovering a link's sign shows "<cause> → <effect>", the sign reading and the explanation; hovering a loop marker shows its label, name, type and story. A box whose name fits and has no description shows no card. Read-only, after a short pause (mouse or pen; never on touch, while a button is held, or while the view moves); Escape dismisses it. Cards are not hoverable (they ignore the pointer and can be cut off at the canvas edge): the inspector shows the same text in full and is the path for touch, and for the keyboard once elements are focusable.
- **Discoverability:** the loop legend ends with "Hover or click a box, sign or loop for details." No per-element hint marks: the AI writes texts for every element, so a mark on each would carry no information.
- **Link geometry:** circular arcs attached to the box boundary; `bend` relative to chord length (default 0.2). By default a link on a loop of three or more variables curves away from that loop's centre (its smallest loop decides), so every loop reads as a rounded shape whichever way it runs; a link and its reverse share the bend and so curve apart; other links curve to their left. A default arc that would run through a box it does not connect tries a stronger or weaker curve, then the other side (a two-way pair keeps its side); if none is clear, the one passing the fewest boxes wins. A bend set by the user always wins (`layout/bends.ts`, `layout/clearance.ts`). Polarity sign near the arrowhead (always a symbol, never colour alone), moved along its own arc or to its inner side when it would sit within 14 px of another arc or sign; delay mark ∥ at the midpoint. The bend handle appears only when the link is selected, on top of the delay mark.
- **First view:** fits the diagram with 56 px around it for arcs and signs, keeps the legend's width free on canvases at least 900 px wide (narrower canvases start with the legend folded), and never zooms in past 125%, so text keeps about the same size in every diagram. The fit button does the same.
- **Loops:** marker "R1 ⟳" at the nearest free spot to the centroid of the loop's variables: inside the loop (for a two-variable loop: between its two arcs), covering no box, arc, sign or other marker (searched for the markers on show; otherwise the centroid). With **8 or fewer loops** all markers are shown; with more, only named loops and the loop being hovered or selected show a marker (the legend always lists all); the ⟳ direction is computed from the geometry (signed polygon area); overlapping markers are offset. Hovering or clicking a loop (marker or legend entry) highlights its links and dims the rest. "Partially analysed" is shown in the legend when the cap was hit.
- **Loop notes:** after a manual edit that breaks, creates or retypes loops, a note under the canvas says so in one line ("Loop R1 Burnout spiral is broken.", "New loop: R2.", "Loop B1 Customers walk away is now reinforcing (R2).") with Undo and a dismiss button. A refused edit (e.g. a duplicate link) shows its reason the same way. The next edit, undo or redo replaces or clears it. Announced politely to screen readers.
- **Drawing links:** the connector dot sits on the box's right edge (always visible on touch screens); while a link is being drawn every box is a drop target. A new link is + and is selected, so its sign and explanation can be set in the inspector.
- **AI changes:** added/changed elements glow for 3 seconds; removed elements fade out; the view pans to changes that are off screen.
- **Keyboard:** Delete, Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z, Escape.
- **View:** zoom controls; fit-to-view after the first draft and after Tidy up.
- **Motion:** honour `prefers-reduced-motion` (no animations, no glow pulsing; highlights become static outlines).

### Layout module

- **First draft** (AI fills an empty diagram): full Tidy up.
- **New variables in an existing diagram:** candidate positions on rings around the variables they connect to are scored on distance, overlap (per the overlap rule) and link crossings; ties broken by row, then column. Existing elements never move.
  - Implemented in `layout/place.ts`: new variables are placed one at a time, the one with the most already-placed neighbours first (ties by id), so chains of new variables grow out from the diagram. Rings are centred on the placed neighbours' average centre (none: right of the diagram); candidates that break the overlap rule are skipped; one crossing (straight lines between box centres) costs as much as 6 cells of distance. If nothing within 80 rings is free, the box goes right of everything.
  - Only AI batches are placed: the AI cannot position variables, while a manual add carries the position where the user double-clicked. Placement happens inside the same undo step. When every variable after the batch is new (a first draft, or one replacing the whole diagram), the batch gets a full Tidy up instead.
- **Tidy up** ("loop circle + force", chosen by the layout spike, §12):
  1. Place the longest loop's variables evenly on a circle, in loop order.
  2. Place each further loop, longest first, as its own smaller circle attached to the variables it shares with already-placed loops, on the side facing away from the main circle's centre.
  3. Place remaining variables (not in any loop) next to their placed neighbours.
  4. Refine with a short, deterministic force simulation (`d3-force`: link, many-body and collision forces; fixed initial positions, fixed tick count).
  5. Snap to the grid, resolve overlaps per the overlap rule, reset bends to default. Animated; one undo step.
- Same input always gives the same output (no randomness).

## 8. Storage, export and import

- **IndexedDB** via `idb-keyval`, database `cld-generator`: `diagram:{id}`, `meta:{id}` (id, title, and `updatedAt` = when last saved, since undo turns the diagram's own `updatedAt` back) and `chat:{id}`.
  - Each diagram has its own `meta` record, written in the same transaction as the diagram. There is no shared index: a save never reads first, and two tabs never overwrite each other's list. A missing or unreadable `meta` is rebuilt from its diagram.
- **Autosave:** debounced 500 ms after a change, and at once on `pagehide` and when the page becomes hidden. Status in the header: "Saving…", "Saved in this browser", or a warning.
  - A save is one write-only transaction, started and committed (`IDBTransaction.commit()`) straight away over a connection kept open. Measured in Chromium: a write made as the page closes is lost if it waits for a read or a later tick.
  - Every save starts at once, even while an older one runs; IndexedDB runs write transactions in the order they start, so an older version never lands after a newer one. Only the newest save sets the status. A failed save is kept and retried on the next change or flush. Opening the database times out after 5 s; a connection the browser closes is reopened.
  - Inspector text not yet committed (Enter or leaving the field) is not part of the diagram: closing the page then shows the browser's "Leave site?" prompt.
  - Holding the Web Lock keeps the page out of the back/forward cache; accepted.
- **Opening:** the most recently changed diagram that can be read; the id breaks ties. A first visit starts from the sample diagram with a new id (until "New diagram" exists, Plan 2b).
- **Migrations:** every load and import passes through versioned migrations, then loops are numbered (`analysis/load.ts`, used for loading; import must use it too), so a file without loop numbers never shows unlabelled loops.
- **Tab ownership:** a tab opening a diagram requests a Web Lock (`navigator.locks`) named after the diagram ID. If another tab holds it, the diagram opens **read-only** with a notice and reloads its content whenever the owning tab announces a save (BroadcastChannel). Locks are released automatically when a tab closes or crashes.
  - _Interim (slice 4a):_ a tab without the lock does not save and says so in the header ("Open in another tab · changes here are not saved"); read-only editing and reloading on the owner's saves follow in slice 4b.
- **Durability:**
  - Request `navigator.storage.persist()` on first save.
  - Banner when a changed diagram hasn't been exported for 7 days (Safari can delete website storage after 7 days without a visit).
  - Help text explains that installing the site as an app (e.g. Safari "Add to Dock", Chrome "Install") protects it from that deletion, **but the installed app has its own separate storage**: move diagrams with export/import.
- **Export:**
  - SVG and PNG (2×) rendered by `export` from the model with the same arc geometry as the canvas — not a DOM screenshot. System font stack. Includes loop markers; legend optional; never selection or UI chrome.
  - _Built:_ an **Export** menu in the header with "PNG image" (2×) and "SVG image". The picture is always light (white background, the light-theme colours), has the diagram's title on top and 32 px of margin, and is drawn from `buildView` so it matches the canvas. File name from the title (e.g. `support-overload.png`). No legend yet.
  - JSON: `{ format: "cld-diagram", schemaVersion, diagram, chat }`.
- **Import:** schema-validated, cap-checked and migrated; always creates a new diagram with a new ID. Title gets " (imported)", or " (imported 2)", " (imported 3)" … if that title already exists.

## 9. Access, cost protection, security and privacy

### Access

- `POST /api/unlock` compares SHA-256 digests of the submitted and configured code with a constant-time comparison.
- On success it sets cookie `cld_access`: payload `{ visitorId (random UUID), codeFingerprint = HMAC(COOKIE_SECRET, ACCESS_CODE), exp (30 days) }`, signed with HMAC-SHA-256 using `COOKIE_SECRET`. Flags: `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`.
- Verification: valid signature, not expired, fingerprint matches the current code. Changing `ACCESS_CODE` therefore invalidates all cookies.
- Every API route except `/api/unlock` verifies the cookie itself.

### Cost protection (OWASP LLM10: unbounded consumption)

- **Rate limits** (Upstash Redis, sliding window; client IP from Vercel's request headers):
  - Unlock: 5 attempts per minute per IP.
  - Chat: 30 messages per hour per `visitorId`, and 100 per hour per IP.
  - Suggest: 60 suggestions per hour per `visitorId`.
- **Global daily token budget** (`DAILY_TOKEN_BUDGET`, default 300,000 while the owner is the only user — about $1 a day with Sonnet 5.5; Redis key per UTC day):
  1. Before each model call: reserve estimated input tokens (request characters ÷ 3) plus the output limit, with an atomic increment. If that exceeds the budget, release it and refuse with a friendly message.
  2. After the call: replace the reservation with actual usage (input + output + cache writes + cache reads).
- Request caps (§4) and per-turn limits (§6).
- Monthly spending limit in the Anthropic console.
- **Provider and models (decided 2026-10-07):** the Anthropic API directly, not a router such as OpenRouter (5.5% fee on credits, one more party seeing diagram text, a translated API). The model call lives in one small server module so a switch stays cheap. Revisit when other users should pay for their own use (OpenRouter's OAuth lets them connect their own account) or evals favour another provider's model.
- **No top-tier models:** chat uses Sonnet 5.5 at most and Haiku 4.5 when the evals show it is good enough; Opus and Fable are not used.
- **Preview deployments:** Vercel Deployment Protection enabled; a separate Anthropic key with a low spending limit.

### Security

- Strict TypeScript; all external input validated by the domain schemas.
- Chat text rendered as plain text (no Markdown in v1).
- Security headers: Content-Security-Policy with per-request nonces (set in `proxy.ts`, following the Next.js CSP guide; allows the Sentry ingest endpoint), `frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`.
- Secrets only in Vercel environment variables (separate for preview and production); Anthropic key server-side only.
- Supply chain: committed lockfile; pnpm with install scripts blocked by default and a minimum release age for new versions; Dependabot or Renovate.
- Prompt injection: the model's only tool edits the requester's own diagram, validated by the domain rules. Accepted for v1.

### Privacy

- The unlock page states that descriptions are processed by Anthropic, retained up to 30 days and not used for training.
- Server logs contain token counts, timings, `visitorId` and error codes — never message or diagram content.
- Sentry: errors and stack traces only; breadcrumbs, session replay and DOM text capture disabled.
- Diagrams are stored only in the user's browser.
- _Amended 2026-10-24:_ diagrams shared through the Claude connector are stored on the server (Upstash, EU) for 90 days after last use; see the [chat connector design](2026-10-24-chat-connector-design.md) §9.4 and `/privacy`.

## 10. Error handling

| Situation                            | Behaviour                                                               |
| ------------------------------------ | ----------------------------------------------------------------------- |
| AI error / timeout / limit / Stop    | Nothing applied; diagram unlocks; error + Retry in chat (not stored)    |
| Invalid AI commands after correction | Valid ones applied; rejected ones listed in the change line             |
| Manual command invalid               | Not applied; inline message at the point of action                      |
| IndexedDB unavailable or full        | Persistent warning: "changes can't be saved — export to keep your work" |
| Corrupt stored record                | Skipped and reported; rest of the list loads                            |
| Invalid or oversized import          | Message stating what is wrong; nothing created                          |
| Loop analysis cap                    | "Partially analysed" in the legend; only enumerated loops shown         |
| Diagram open in another tab          | Read-only with notice (§8)                                              |
| Canvas crash                         | Error boundary: reload last saved state or export it                    |
| Browser errors                       | Reported to Sentry (§9), no diagram content                             |

## 11. Testing and evaluation

- **Unit (Vitest, test-first):** `model` (normalisation, caps, migrations), `analysis` (enumeration order, cap, canonical keys with numeric ordering, R/B, numbering incl. flip and flip-back, re-formed loops, orphan limit), `commands` (each command, validation rules in §5, tempIds, dependencies, cascades, change summary), `layout` (determinism, overlap rule), `ai` (prompt encoding, history trimming, wire-to-domain mapping), `export` (geometry).
- **Property-based (fast-check):** loop is B ⇔ odd number of − links; canonical key independent of starting point; apply-then-undo restores the previous diagram; numbers are never reused; placement never violates the overlap rule.
- **Contract test:** every object accepted by the wire schema is mapped to a domain command and validated by domain rules; the wire schema compiles within strict-mode limits (counted optional and union parameters).
- **E2E (Playwright, recorded AI responses):** unlock → describe → diagram with loops → manual edit → undo → export/import round trip; Stop during a reply; read-only second tab.
- **Evals (manual run, real model, not in CI):** 15–20 descriptions (partly from Meadows' _Thinking in Systems_) with expected variables (with accepted synonyms), links, signs, delays and loops. Metrics: valid-batch rate, variable/link/loop recovery, sign and delay accuracy, tokens and cost per case. Compares: Sonnet 5.5 vs Haiku 4.5; single-stage vs two-stage first draft; compact vs JSON encoding.
- **CI (GitHub Actions on every PR):** typecheck, lint, unit, property, contract and E2E tests. Vercel preview per PR.
- **Accessibility:** WCAG 2.2 AA for all non-canvas UI.

## 12. Delivery order

1. ~~Layout spike~~ — **done 2026-10-06.** Compared ELK layered, ELK stress, d3-force, loop circle, and loop circle + force on 5 diagrams (3–14 variables). Loop circle + force won: 2 crossings, 3 arrows behind boxes and 97% readable loops in total, versus 11 / 13 / 82% for ELK layered (n8n-style). Dense diagrams showed that markers for all loops are unreadable, hence the marker rule in §7.
2. **Implementation plan** (writing-plans), using the spike result.
3. Implementation, test-first, in module order: `model` → `analysis` → `commands` → `layout` → `store` → `export` → `ai` → `ui` → `evals`.

## 13. Configuration

| Variable                                                                           | Purpose                                                    |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `ANTHROPIC_API_KEY`                                                                | Claude API (separate keys for preview and production)      |
| `ACCESS_CODE`                                                                      | Shared access code                                         |
| `COOKIE_SECRET`                                                                    | HMAC key for cookies (≥ 32 random bytes)                   |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`                               | Rate limits and token budget                               |
| `DAILY_TOKEN_BUDGET`                                                               | Default 300,000 (single-user phase)                        |
| `RATE_CHAT_PER_VISITOR_HOUR`, `RATE_CHAT_PER_IP_HOUR`, `RATE_UNLOCK_PER_IP_MINUTE` | Defaults 30, 100, 5                                        |
| `CLAUDE_MODEL`                                                                     | Sonnet 5.5 or Haiku 4.5, chosen by evals; never Opus/Fable |
| `SUGGEST_MODEL`                                                                    | Small model for text suggestions (default Haiku 4.5)       |
| `RATE_SUGGEST_PER_VISITOR_HOUR`                                                    | Default 60                                                 |
| `NEXT_PUBLIC_SENTRY_DSN`                                                           | Browser error reporting                                    |

## Appendix A — Tooling

pnpm · Next.js 16 · React · TypeScript (strict) · Tailwind CSS · shadcn/ui · @xyflow/react · d3-force · Zustand · zod · Vercel AI SDK (`ai`, `@ai-sdk/anthropic`) · idb-keyval · @upstash/ratelimit + @upstash/redis · Vitest · fast-check · Playwright · ESLint · Prettier · Sentry.

## Appendix B — Decisions and sources

| Topic                | Decision                                                                                                                                                               | Source                                                                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Request interception | `proxy.ts` (Next.js 16 rename) for page redirects only; access verified in route handlers                                                                              | [Next.js 16](https://nextjs.org/blog/next-16); CVE-2025-29927                                                                                                    |
| Safari storage       | 7-day eviction; persist(), export reminders, optional install (separate storage)                                                                                       | [qnotepad, 2026](https://qnotepad.com/blog/indexeddb-storage-limits-safari-firefox-chrome)                                                                       |
| Cost risk            | Treat as OWASP LLM10 unbounded consumption                                                                                                                             | [OWASP Top 10 for LLMs 2025](https://owasp.github.io/www-project-top-10-for-large-language-model-applications/assets/PDF/OWASP-Top-10-for-LLMs-v2025.pdf)        |
| AI output format     | Strict tool use with a loose wire schema; domain validation is authoritative (strict mode lacks length/count/numeric constraints and limits optional/union parameters) | [Claude structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)                                                            |
| AI SDK               | Tool call without `execute`; max 2 calls; UI message stream with data parts; Anthropic prompt caching                                                                  | [AI SDK tool calling](https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling), [Anthropic provider](https://ai-sdk.dev/providers/ai-sdk-providers/anthropic) |
| Function duration    | Default 300 s is ample                                                                                                                                                 | [Vercel Fluid compute](https://vercel.com/docs/fluid-compute)                                                                                                    |
| Data handling        | API data not used for training; 30-day retention                                                                                                                       | [Claude API data retention](https://www.getvoibe.com/resources/claude-api-data-retention/)                                                                       |
| Hosting plan         | Hobby is non-commercial only; Pro needed once commercial                                                                                                               | [Vercel Hobby plan](https://vercel.com/docs/plans/hobby)                                                                                                         |
| AI quality approach  | Evaluate two-stage prompting and encoding; recovery/sign/delay metrics                                                                                                 | [LLM CLD generation, 2025](https://www.alphaxiv.org/abs/2503.21798)                                                                                              |
| Link drawing         | Loopy-style arcs (single bend parameter)                                                                                                                               | [ncase/loopy](https://github.com/ncase/loopy)                                                                                                                    |
| Canvas               | React Flow custom floating edges                                                                                                                                       | [React Flow floating edges](https://reactflow.dev/examples/edges/floating-edges)                                                                                 |
| Tidy-up layout       | Loop circle + force refinement (d3-force); no ELK                                                                                                                      | Layout spike 2026-10-06 (§12)                                                                                                                                    |
| Tab ownership        | Web Locks API (auto-released on tab close/crash)                                                                                                                       | [MDN Web Locks API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API)                                                                              |
