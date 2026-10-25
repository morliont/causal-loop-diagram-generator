# Roadmap and backlog

Agreed on 2026-10-07 after three reviews of the code, the architecture and the product.

## Next, in this order

1. ~~**Bug fixes** (with the saving PR)~~ done, PR #10:: undo/redo shortcuts on AZERTY and QWERTZ, Backspace deleting while focus is on a button or checkbox, new diagrams marked as titled by the user, an ARIA label, "partially analysed" at exactly 200 loops.
2. ~~**Groundwork for the AI**~~ done (nothing visible): place new variables near their neighbours (spec §7), give history steps a source and change-set id so AI steps can be undone and highlighted, a lock and read-only flag in the editor state, number loops when a diagram is loaded or imported.
3. **Chat connector** ([spec](../specs/2026-10-24-chat-connector-design.md)): Claude draws and edits diagrams stored on the server through an MCP connector; the site opens and syncs them. Pulls part of step 6 (rate limits, spec §9.1) into this project.
4. **AI chat, first version** (in-site chat, after the connector; the site is now open to everyone, so it needs its own protection first: access code or per-visitor budget, v1 §9), with an evaluation set of about 10 real descriptions. Proves the product's core promise before more polish.
5. **First-run screen**: "Describe your situation" next to "Explore the example" (waits for the AI chat). Built: one line of gesture hints, a Delete button in the inspector, the loops a variable or link is part of, Examples in the Diagrams menu (and `?example=` links), and a Feedback popup (Tally).
6. **"New diagram" and PNG export**, and nothing more from the drawer yet. Built: New diagram, the Diagrams menu, title editing, duplicate and delete, and PNG/SVG export.
7. Per-visitor rate limits and the rest of §9 (partly done by the connector, spec §9.1), before anyone else gets the URL (the access code itself ships with step 4).

## Decisions

- 2026-10-07, money and models: only the owner uses the app for now. Anthropic API directly (no OpenRouter yet), chat on Sonnet 5.5 at most (Haiku 4.5 if the evals allow), never Opus or Fable. The access code ships with the AI chat, since the site's URL is public. Daily token budget 300,000 plus a monthly limit in the Anthropic console. Revisit OpenRouter when other people should pay for their own use.

- 2026-10-07, AI chat on hold: the API account will be set up under Thijs's own company once it has a bank account (not the Peripass account). Until then, work continues on steps that need no AI.

## Postponed (decided 2026-10-07; revisit when the reason no longer holds)

| Item                                                                                                     | Why postponed                                                                                                                |
| -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Read-only second tab that reloads on the owner's saves (slice 4b, spec §8)                               | The warning in the header is enough for now. Note: the lock is never released, which matters once a tab can switch diagrams. |
| Suggest button for empty descriptions (spec §6, Plan 3)                                                  | The chat writes these texts anyway.                                                                                          |
| Full drawer (left strip) with import                                                                     | Rename, duplicate and delete are in the Diagrams menu; the drawer is designed together with the chat panel.                  |
| JSON export and import                                                                                   | Wait until people come back to the product.                                                                                  |
| 7-day export reminder banner (spec §8)                                                                   | Same; depends on export.                                                                                                     |
| Performance work: fewer loop searches per edit, cheaper copies in applyBatch, structureKey               | No slowness measured yet on realistic diagrams.                                                                              |
| Splitting DiagramCanvas.tsx, moving TextField to its own file, one keyboard dispatcher                   | Do it when we next work in those files.                                                                                      |
| Validation messages from applyBatch instead of repeated checks in canvas/create.ts and canvas/inspect.ts | Do it with the AI groundwork if it gets in the way.                                                                          |

## Smaller findings to pick up along the way

- Longer loop notes for newcomers: "New reinforcing loop R2: Agent stress → Overtime → …".
- "Best on desktop" message on small screens (spec), and Tidy up / fit-to-view buttons.
- Change lines are wrong when loop analysis hits its cap (`summary.ts` ignores `complete`).
- Keyboard access to variables and links (spec defers it; the hover-card comment claims the inspector works by keyboard).
- A failed save is only retried on the next change or when the page closes; add a timed retry.
- After an IndexedDB open times out, a late connection stays open; close it.
- Escape in an inspector field and deleting or undoing the selection drop focus on the page body.
- Tidy up can silently leave overlapping boxes after 1000 iterations.
- No DOM tests yet (inspector fields, keyboard handlers, autosave wiring, IndexedDB and Web Locks).
- Lint rules that enforce the module boundaries from the spec.
- Layout (from the visual review of the eval drafts, 2026-10-07): loops attached to the same box get stacked in a column (e.g. `sonnet/08`); spread them around the shared box in `seedPositions` and try box swaps after `refine` to cut crossings.
- Signs switch between the inside and outside of loops from arc to arc; the "−" reads weaker than the "+". Small diagrams now look small on a big canvas (zoom capped at 125%).

- After the connector: **Discoverability** brainstorm (`llms.txt`, connector directories for Claude and ChatGPT, landing page copy).
