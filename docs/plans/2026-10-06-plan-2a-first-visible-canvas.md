# Plan 2a — First Visible Canvas

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the last open parsing issue from Plan 1, build the layout engine (grid boxes, arc arrows, Tidy up, loop markers), and show a read-only canvas with a sample diagram, its loops and an interactive loop legend on the home page.

**Architecture:** Pure layout code lives in `src/layout` (no React) and is unit-tested. `src/canvas/view.ts` derives everything the canvas draws from a `Diagram` (pure, tested). React components in `src/components/canvas` render that view with React Flow (`@xyflow/react`): custom variable nodes, custom arc edges drawn from precomputed geometry, loop markers in a `ViewportPortal`, a legend `Panel`. The home page builds a sample diagram with `applyBatch` + Tidy up and renders it. Editing, storage and the AI arrive in later plans.

**Tech Stack:** Next.js 16 · React 19 · TypeScript (strict) · @xyflow/react 12 · d3-force 3 · Vitest.

**Spec:** `docs/specs/2026-10-06-cld-generator-v1-design.md` — read §4 (data model, caps), §7 (editor and layout) before starting.

## Roadmap

| Plan                                     | Delivers                                                                                                               |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 1. Foundation and domain core            | Done (merged)                                                                                                          |
| **2a. First visible canvas** (this plan) | Parsing fix, layout engine, read-only sample canvas with loop legend                                                   |
| 2b. Editing and saving                   | Store with undo, editing interactions, placement of new variables, IndexedDB, drawer, export/import, Vercel deployment |
| 3. AI conversation                       | Access, rate limits, chat route, chat panel, change lines, evals                                                       |
| 4. Hardening and launch                  | Security headers, Sentry, privacy, E2E, accessibility                                                                  |

## Global Constraints

- Package manager **pnpm** only. Node 24 in CI.
- TypeScript `strict` + `noUncheckedIndexedAccess`. Every task ends with `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` passing with pristine output; run `pnpm format` before committing.
- `src/model`, `src/analysis`, `src/commands`, `src/layout`, `src/canvas`, `src/sample` must not import React, Next.js or browser APIs. Only `src/components` and `src/app` may.
- Grid cell **24 px**. Variable boxes 4–10 columns wide, one row per text line plus one (max 3 lines). Overlap rule: two boxes, each grown by a 1-cell margin (24 px), never intersect after Tidy up.
- Default link bend **0.2** × chord length; every link bulges to the left of its direction of travel (so A→B and B→A separate).
- Polarity is always shown as a symbol (+ / −), never by colour alone. Delays are drawn as ∥ at the arc midpoint.
- Loop markers: all markers when there are **8 or fewer** loops; otherwise only named loops and the active (hovered/pinned) one.
- Ids have at most 10 digits; counters are capped at `CAPS.maxCounter` (1,000,000,000).
- Tidy up is deterministic: same diagram in, same positions out.
- Commit messages: conventional style, ending with the Co-Authored-By trailer your own harness attribution specifies. Do not push.

## File structure

```
src/
  model/            (Task 1 edits: caps.ts, ids.ts, schema.ts, migrations.ts; new limits.test.ts)
  commands/apply.ts (Task 1 edit)
  analysis/numbering.ts (Task 1 edit)
  layout/
    grid.ts         grid size, box sizing, name wrapping, rect helpers
    arc.ts          arc geometry for links (path, ends, sign position, midpoint)
    tidy.ts         Tidy up: loop circles + force refinement + grid snap
    markers.ts      loop marker positions, direction, visibility rule
  sample/
    supportOverload.ts  sample diagram for the home page
  canvas/
    view.ts         DiagramView: everything the canvas draws, derived from a Diagram
  components/canvas/
    DiagramCanvas.tsx   React Flow canvas (client component)
    LoopLegend.tsx      loop legend panel (client component)
  app/
    page.tsx, layout.tsx, globals.css
```

---

### Task 1: Bound ids and counters so loading never throws

Closes the two findings parked at the end of Plan 1: `parseDiagram` threw on ids with 309+ digits, and counters at `Number.MAX_SAFE_INTEGER` parsed but broke the next edit.

**Files:**

- Modify: `src/model/caps.ts`, `src/model/ids.ts`, `src/model/schema.ts`, `src/model/migrations.ts`, `src/commands/apply.ts`, `src/analysis/numbering.ts`
- Test: `src/model/limits.test.ts` (new)

**Interfaces:**

- Produces: `CAPS.maxCounter = 1_000_000_000`; id patterns limited to 10 digits; `idNumber` throws only for unsafe integers; `parseDiagram` never throws (defensive catch); `applyBatch` rejects new variables/links with `"variable id limit reached"` / `"link id limit reached"` once a counter reaches the cap; `numberLoops` leaves a loop unnumbered (label `""`) rather than exceed the cap.

- [ ] **Step 1: Write the failing test**

`src/model/limits.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { applyBatch } from "@/commands/apply";
import { findLoops } from "@/analysis/loops";
import { labelLoops, numberLoops } from "@/analysis/numbering";
import { makeDiagram, T1 } from "@/test/fixtures";
import { CAPS } from "./caps";
import { parseDiagram } from "./migrations";
import { diagramSchema } from "./schema";

const huge = "9".repeat(400);

describe("id and counter limits", () => {
  it("rejects absurdly long ids and loop keys without throwing", () => {
    const base = makeDiagram(["A", "B"], [["A", "B", "+"]]);
    const withVariable = {
      ...base,
      variables: { ...base.variables, [`v${huge}`]: { ...base.variables.v1!, id: `v${huge}` } },
    };
    const withLink = {
      ...base,
      links: { ...base.links, [`l${huge}`]: { ...base.links.l1!, id: `l${huge}` } },
    };
    const withLoop = { ...base, loops: { [`v1>v${huge}`]: { numbers: { R: 1 } } } };
    for (const raw of [withVariable, withLink, withLoop]) {
      const result = parseDiagram(JSON.parse(JSON.stringify(raw)));
      expect(result.ok).toBe(false);
    }
  });

  it("rejects counters above the counter cap", () => {
    const d = makeDiagram(["A"], []);
    d.counters.nextVariable = CAPS.maxCounter + 1;
    expect(parseDiagram(d).ok).toBe(false);
  });

  it("refuses new ids once a counter reaches the cap, keeping the diagram valid", () => {
    const d = makeDiagram(["A", "B"], []);
    d.counters.nextVariable = CAPS.maxCounter;
    d.counters.nextLink = CAPS.maxCounter;
    expect(parseDiagram(d).ok).toBe(true);
    const result = applyBatch(
      d,
      [
        { op: "addVariable", tempId: "t1", name: "C" },
        { op: "addLink", from: "v1", to: "v2", polarity: "+" },
      ],
      { source: "ai", now: T1 },
    );
    expect(result.rejected.map((r) => r.reason)).toEqual([
      "variable id limit reached",
      "link id limit reached",
    ]);
    expect(diagramSchema.safeParse(result.diagram).success).toBe(true);
  });

  it("leaves a loop unnumbered instead of exceeding the loop-number cap", () => {
    const d = makeDiagram(
      ["A", "B"],
      [
        ["A", "B", "+"],
        ["B", "A", "+"],
      ],
    );
    d.counters.nextR = CAPS.maxCounter;
    const numbered = numberLoops(d, findLoops(d));
    expect(numbered.counters.nextR).toBe(CAPS.maxCounter);
    expect(labelLoops(numbered, findLoops(numbered))[0]?.label).toBe("");
    expect(diagramSchema.safeParse(numbered).success).toBe(true);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test src/model/limits.test.ts`
Expected: FAIL — the first test throws `Not a numbered id: v999…`, and `CAPS.maxCounter` is undefined.

- [ ] **Step 3: Apply the implementation**

Apply exactly this change (save it to a file and run `git apply <file>`, or edit by hand):

```diff
diff --git a/src/analysis/numbering.ts b/src/analysis/numbering.ts
index efb9f19..fd5c23b 100644
--- a/src/analysis/numbering.ts
+++ b/src/analysis/numbering.ts
@@ -30,8 +30,8 @@ export function numberLoops(
   for (const loop of analysis.loops) {
     current.add(loop.key);
     const entry = getOwn(loops, loop.key) ?? { numbers: {} };
-    if (entry.numbers[loop.type] === undefined) {
-      const counter = loop.type === "R" ? "nextR" : "nextB";
+    const counter = loop.type === "R" ? "nextR" : "nextB";
+    if (entry.numbers[loop.type] === undefined && counters[counter] < CAPS.maxCounter) {
       loops[loop.key] = { ...entry, numbers: { ...entry.numbers, [loop.type]: counters[counter] } };
       counters[counter] += 1;
     }
diff --git a/src/commands/apply.ts b/src/commands/apply.ts
index 5391acf..e8a0613 100644
--- a/src/commands/apply.ts
+++ b/src/commands/apply.ts
@@ -121,6 +121,7 @@ export function applyBatch(
         const name = normalized.value;
         const existing = variableNamed(name);
         if (existing) return `name exists as ${existing}`;
+        if (draft.counters.nextVariable >= CAPS.maxCounter) return "variable id limit reached";
         const id = `v${draft.counters.nextVariable}`;
         draft.counters.nextVariable += 1;
         draft.variables[id] = {
@@ -171,6 +172,7 @@ export function applyBatch(
         if (Object.keys(draft.links).length >= CAPS.links) {
           return `link limit (${CAPS.links}) reached`;
         }
+        if (draft.counters.nextLink >= CAPS.maxCounter) return "link id limit reached";
         const id = `l${draft.counters.nextLink}`;
         draft.counters.nextLink += 1;
         draft.links[id] = {
diff --git a/src/model/caps.ts b/src/model/caps.ts
index e99340e..c26dd8e 100644
--- a/src/model/caps.ts
+++ b/src/model/caps.ts
@@ -15,4 +15,6 @@ export const CAPS = {
   maxLoopSearchSteps: 100_000,
   undoSteps: 100,
   maxBatchCommands: 200,
+  /** Upper bound for id and loop-number counters; ids therefore have at most 10 digits. */
+  maxCounter: 1_000_000_000,
 } as const;
diff --git a/src/model/ids.ts b/src/model/ids.ts
index cce206f..e4b8a03 100644
--- a/src/model/ids.ts
+++ b/src/model/ids.ts
@@ -1,16 +1,16 @@
-export const VAR_ID = /^v[1-9]\d*$/;
-export const LINK_ID = /^l[1-9]\d*$/;
-export const TEMP_ID = /^t[1-9]\d*$/;
-export const LOOP_LABEL = /^[RB][1-9]\d*$/;
+export const VAR_ID = /^v[1-9]\d{0,9}$/;
+export const LINK_ID = /^l[1-9]\d{0,9}$/;
+export const TEMP_ID = /^t[1-9]\d{0,9}$/;
+export const LOOP_LABEL = /^[RB][1-9]\d{0,9}$/;
 /** A loop key: two or more variable ids joined with ">". */
-export const LOOP_KEY = /^v[1-9]\d*(>v[1-9]\d*)+$/;
+export const LOOP_KEY = /^v[1-9]\d{0,9}(>v[1-9]\d{0,9})+$/;
 /** A variable reference in a command: a variable id or a temp id. */
-export const VARIABLE_REF = /^[vt][1-9]\d*$/;
+export const VARIABLE_REF = /^[vt][1-9]\d{0,9}$/;

 /** The numeric part of an id such as "v12" or "l3". */
 export function idNumber(id: string): number {
   const n = Number(id.slice(1));
-  if (!Number.isInteger(n) || n < 1) throw new Error(`Not a numbered id: ${id}`);
+  if (!Number.isSafeInteger(n) || n < 1) throw new Error(`Not a numbered id: ${id}`);
   return n;
 }

diff --git a/src/model/migrations.ts b/src/model/migrations.ts
index f524885..013d004 100644
--- a/src/model/migrations.ts
+++ b/src/model/migrations.ts
@@ -51,6 +51,11 @@ export function parseDiagram(raw: unknown): Result<Diagram> {
     if (typeof next !== "number" || next <= version) return err(`migration from ${version} failed`);
     version = next;
   }
-  const parsed = diagramSchema.safeParse(current);
-  return parsed.success ? ok(parsed.data) : err(formatIssues(parsed.error));
+  try {
+    const parsed = diagramSchema.safeParse(current);
+    return parsed.success ? ok(parsed.data) : err(formatIssues(parsed.error));
+  } catch (error) {
+    // Defensive: validation is meant to be total; never let a bug crash a load or import.
+    return err(`invalid diagram (${error instanceof Error ? error.message : "unknown error"})`);
+  }
 }
diff --git a/src/model/schema.ts b/src/model/schema.ts
index 7133914..b5df9e0 100644
--- a/src/model/schema.ts
+++ b/src/model/schema.ts
@@ -33,11 +33,13 @@ export const loopEntrySchema = z.object({
   name: z.string().min(1).max(CAPS.loopNameLength).optional(),
 });

+const counter = z.number().int().positive().max(CAPS.maxCounter);
+
 export const countersSchema = z.object({
-  nextVariable: z.number().int().positive(),
-  nextLink: z.number().int().positive(),
-  nextR: z.number().int().positive(),
-  nextB: z.number().int().positive(),
+  nextVariable: counter,
+  nextLink: counter,
+  nextR: counter,
+  nextB: counter,
 });

 const diagramShape = z.object({
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test`
Expected: PASS (all suites, including the existing fuzz properties).

- [ ] **Step 5: Commit**

```bash
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test
git add src/model src/commands src/analysis
git commit -m "fix(model): bound id digits and counters so parsing never throws

Co-Authored-By: <your harness's attribution line>"
```

---

### Task 2: Canvas dependencies and grid box sizing

**Files:**

- Modify: `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`
- Create: `src/layout/grid.ts`
- Test: `src/layout/grid.test.ts`

**Interfaces:**

- Produces: `GRID = 24`; `BOX_TEXT`; `interface BoxSize { cols; rows; lines: string[] }`; `interface Rect { x; y; width; height }`; `interface Point { x; y }`; `wrapName(name, maxChars?) → string[]`; `boxSize(name) → BoxSize`; `boxRect(position, size) → Rect`; `rectCenter(rect) → Point`; `rectsOverlap(a, b, margin = 0) → boolean`.

- [ ] **Step 1: Install the canvas dependencies**

```bash
pnpm add @xyflow/react d3-force
pnpm add -D @types/d3-force
```

If pnpm fails with `ERR_PNPM_NO_MATURE_MATCHING_VERSION` for a package that is **already in `pnpm-lock.yaml`** (it re-checks locked versions younger than the 3-day `minimumReleaseAge`), add that exact `name@version` to an exclusion list in `pnpm-workspace.yaml` and retry, repeating for each such package:

```yaml
minimumReleaseAgeExclude:
  - "@napi-rs/wasm-runtime@1.2.5"
  - "vite@8.3.3"
```

Never exclude the newly added packages themselves and never lower `minimumReleaseAge`. Expected versions: `@xyflow/react` 12.x, `d3-force` 3.x, `@types/d3-force` 3.x. Report every exclusion you added.

- [ ] **Step 2: Write the failing test**

`src/layout/grid.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { boxRect, boxSize, GRID, rectsOverlap, wrapName } from "./grid";

describe("wrapName", () => {
  it("keeps short names on one line", () => {
    expect(wrapName("Wait time")).toEqual(["Wait time"]);
  });

  it("wraps on spaces and splits words longer than a line", () => {
    expect(wrapName("Customer satisfaction score", 12)).toEqual([
      "Customer",
      "satisfaction",
      "score",
    ]);
    expect(wrapName("Supercalifragilistic", 8)).toEqual(["Supercal", "ifragili", "stic"]);
  });

  it("cuts after three lines with an ellipsis", () => {
    const lines = wrapName("one two three four five six seven", 8);
    expect(lines).toHaveLength(3);
    expect(lines[2]!.endsWith("…")).toBe(true);
  });
});

describe("boxSize", () => {
  it("is 4–10 columns wide and one row taller than its lines", () => {
    expect(boxSize("A")).toEqual({ cols: 4, rows: 2, lines: ["A"] });
    const long = boxSize("Customer satisfaction with the onboarding experience");
    expect(long.cols).toBe(10);
    expect(long.rows).toBe(long.lines.length + 1);
  });
});

describe("rects", () => {
  it("converts grid positions to pixels", () => {
    expect(boxRect({ col: 2, row: 3 }, boxSize("A"))).toEqual({
      x: 2 * GRID,
      y: 3 * GRID,
      width: 4 * GRID,
      height: 2 * GRID,
    });
  });

  it("detects overlap including a margin", () => {
    const a = { x: 0, y: 0, width: 96, height: 48 };
    const b = { x: 120, y: 0, width: 96, height: 48 };
    expect(rectsOverlap(a, b)).toBe(false);
    expect(rectsOverlap(a, b, GRID)).toBe(true);
  });
});
```

- [ ] **Step 3: Run it to verify it fails**

Run: `pnpm test src/layout/grid.test.ts`
Expected: FAIL — cannot resolve `./grid`.

- [ ] **Step 4: Implement**

`src/layout/grid.ts`:

```ts
import type { Position } from "@/model/schema";

/** Grid cell size in pixels at 100% zoom (spec §7). */
export const GRID = 24;

/** Text metrics used to size variable boxes. Must match the canvas font (14px). */
export const BOX_TEXT = {
  charWidth: 7.5,
  lineHeight: 18,
  paddingX: 12,
  minCols: 4,
  maxCols: 10,
  maxLines: 3,
} as const;

export interface BoxSize {
  cols: number;
  rows: number;
  /** The name split into display lines (at most 3; the last ends with "…" if cut). */
  lines: string[];
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

const MAX_CHARS = Math.floor(
  (BOX_TEXT.maxCols * GRID - 2 * BOX_TEXT.paddingX) / BOX_TEXT.charWidth,
);

/** Word-wraps a name to at most `maxLines` lines of `maxChars`; long words are split. */
export function wrapName(name: string, maxChars: number = MAX_CHARS): string[] {
  const words = name.split(" ").flatMap((word) => {
    const parts: string[] = [];
    for (let i = 0; i < word.length; i += maxChars) parts.push(word.slice(i, i + maxChars));
    return parts.length ? parts : [""];
  });
  const lines: string[] = [];
  for (const word of words) {
    const last = lines.at(-1);
    if (last !== undefined && `${last} ${word}`.length <= maxChars)
      lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  if (lines.length <= BOX_TEXT.maxLines) return lines;
  const kept = lines.slice(0, BOX_TEXT.maxLines);
  const lastLine = kept[BOX_TEXT.maxLines - 1]!;
  kept[BOX_TEXT.maxLines - 1] = `${lastLine.slice(0, maxChars - 1)}…`;
  return kept;
}

/** Box size in grid cells: 4–10 columns wide, one row per text line plus one. */
export function boxSize(name: string): BoxSize {
  const lines = wrapName(name);
  const widest = Math.max(...lines.map((l) => l.length));
  const cols = Math.min(
    BOX_TEXT.maxCols,
    Math.max(
      BOX_TEXT.minCols,
      Math.ceil((widest * BOX_TEXT.charWidth + 2 * BOX_TEXT.paddingX) / GRID),
    ),
  );
  return { cols, rows: lines.length + 1, lines };
}

/** Pixel rectangle of a variable box. */
export function boxRect(position: Position, size: BoxSize): Rect {
  return {
    x: position.col * GRID,
    y: position.row * GRID,
    width: size.cols * GRID,
    height: size.rows * GRID,
  };
}

export function rectCenter(rect: Rect): Point {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

/** True if two rects, each grown by `margin` pixels on every side, intersect. */
export function rectsOverlap(a: Rect, b: Rect, margin = 0): boolean {
  return (
    a.x - margin < b.x + b.width + margin &&
    b.x - margin < a.x + a.width + margin &&
    a.y - margin < b.y + b.height + margin &&
    b.y - margin < a.y + a.height + margin
  );
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm test src/layout`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test
git add package.json pnpm-lock.yaml pnpm-workspace.yaml src/layout
git commit -m "feat(layout): add canvas dependencies and grid box sizing

Co-Authored-By: <your harness's attribution line>"
```

---

### Task 3: Arc geometry for links

**Files:**

- Create: `src/layout/arc.ts`
- Test: `src/layout/arc.test.ts`

**Interfaces:**

- Consumes: `Rect`, `Point`, `rectCenter` (Task 2).
- Produces: `DEFAULT_BEND = 0.2`; `interface ArcGeometry { path: string; start: Point; end: Point; signAt: Point; mid: Point; midAngle: number }`; `arcGeometry(from: Rect, to: Rect, bend?: number) → ArcGeometry | null`.

- [ ] **Step 1: Write the failing test**

`src/layout/arc.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { arcGeometry, DEFAULT_BEND } from "./arc";
import type { Point, Rect } from "./grid";

const a: Rect = { x: 0, y: 0, width: 96, height: 48 };
const b: Rect = { x: 400, y: 0, width: 96, height: 48 };

const inside = (p: Point, r: Rect) =>
  p.x > r.x && p.x < r.x + r.width && p.y > r.y && p.y < r.y + r.height;

describe("arcGeometry", () => {
  it("starts and ends outside both boxes", () => {
    const g = arcGeometry(a, b)!;
    expect(inside(g.start, a)).toBe(false);
    expect(inside(g.end, b)).toBe(false);
    expect(g.path.startsWith("M ")).toBe(true);
    expect(g.path).toContain(" A ");
  });

  it("bulges to the left of travel, so opposite links take separate curves", () => {
    const forward = arcGeometry(a, b)!;
    const back = arcGeometry(b, a)!;
    // Travelling right (screen coordinates, y down) the left side is up: smaller y.
    expect(forward.mid.y).toBeLessThan(24);
    expect(back.mid.y).toBeGreaterThan(24);
    expect(Math.abs(forward.mid.y - back.mid.y)).toBeGreaterThan(100);
  });

  it("bulges by about bend × chord", () => {
    const g = arcGeometry(a, b, DEFAULT_BEND)!;
    const chord = 400;
    expect(24 - g.mid.y).toBeCloseTo(DEFAULT_BEND * chord, -1);
  });

  it("draws a straight line for zero bend", () => {
    const g = arcGeometry(a, b, 0)!;
    expect(g.path).toContain(" L ");
    expect(g.mid.y).toBeCloseTo(24, 5);
  });

  it("puts the sign on the outside of the curve, near the arrowhead", () => {
    const g = arcGeometry(a, b)!;
    expect(g.signAt.x).toBeGreaterThan(250);
    expect(g.signAt.y).toBeLessThan(g.end.y);
  });

  it("returns null when the boxes overlap completely", () => {
    expect(arcGeometry(a, { ...a, x: 10 })).toBeNull();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test src/layout/arc.test.ts`
Expected: FAIL — cannot resolve `./arc`.

- [ ] **Step 3: Implement**

`src/layout/arc.ts`:

```ts
import { rectCenter, type Point, type Rect } from "./grid";

/** Default link bend: sagitta as a fraction of the chord length (spec §7). */
export const DEFAULT_BEND = 0.2;

/** Gap between an arrow's ends and the box borders, in pixels. */
const END_GAP = 4;
const SAMPLES = 120;

export interface ArcGeometry {
  /** SVG path data from the source box border to the target box border. */
  path: string;
  start: Point;
  end: Point;
  /** Where the polarity sign goes: near the arrowhead, on the outside of the curve. */
  signAt: Point;
  /** Midpoint of the visible arc and the tangent angle there (radians), for the delay mark. */
  mid: Point;
  midAngle: number;
}

const inside = (p: Point, r: Rect, pad: number) =>
  p.x > r.x - pad && p.x < r.x + r.width + pad && p.y > r.y - pad && p.y < r.y + r.height + pad;

const mod = (a: number, m: number) => ((a % m) + m) % m;

/**
 * Circular arc from the centre of `from` to the centre of `to`, bulging to the left of the
 * direction of travel by `bend × chord length`, clipped where it leaves/enters the boxes.
 * Because every link bulges to its own left, A→B and B→A draw as two separate curves.
 * Returns null when the boxes overlap so much that no arc is visible.
 */
export function arcGeometry(from: Rect, to: Rect, bend: number = DEFAULT_BEND): ArcGeometry | null {
  const a = rectCenter(from);
  const b = rectCenter(to);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1) return null;
  const normal = { x: dy / chord, y: -dx / chord };
  const sagitta = bend * chord;

  let points: Point[];
  let circle: { cx: number; cy: number; r: number; sweep: number } | null = null;

  if (Math.abs(sagitta) < 0.5) {
    points = Array.from({ length: SAMPLES + 1 }, (_, i) => ({
      x: a.x + (dx * i) / SAMPLES,
      y: a.y + (dy * i) / SAMPLES,
    }));
  } else {
    const r = (chord * chord) / 4 / Math.abs(sagitta) / 2 + Math.abs(sagitta) / 2;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const offset = sagitta - Math.sign(sagitta) * r;
    const cx = mx + normal.x * offset;
    const cy = my + normal.y * offset;
    const peak = { x: mx + normal.x * sagitta, y: my + normal.y * sagitta };
    const angA = Math.atan2(a.y - cy, a.x - cx);
    const angB = Math.atan2(b.y - cy, b.x - cx);
    const angP = Math.atan2(peak.y - cy, peak.x - cx);
    const ccw = mod(angB - angA, 2 * Math.PI);
    const sweep = mod(angP - angA, 2 * Math.PI) < ccw ? ccw : ccw - 2 * Math.PI;
    circle = { cx, cy, r, sweep };
    points = Array.from({ length: SAMPLES + 1 }, (_, i) => {
      const t = angA + (sweep * i) / SAMPLES;
      return { x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) };
    });
  }

  const first = points.findIndex((p) => !inside(p, from, END_GAP));
  let last = -1;
  for (let i = points.length - 1; i >= 0; i--) {
    if (!inside(points[i]!, to, END_GAP)) {
      last = i;
      break;
    }
  }
  if (first < 0 || last <= first) return null;
  const visible = points.slice(first, last + 1);
  const start = visible[0]!;
  const end = visible.at(-1)!;

  let path: string;
  if (circle) {
    const span = (Math.abs(circle.sweep) * (last - first)) / SAMPLES;
    const largeArc = span > Math.PI ? 1 : 0;
    const sweepFlag = circle.sweep > 0 ? 1 : 0;
    const r = circle.r.toFixed(2);
    path = `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} ${sweepFlag} ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
  } else {
    path = `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} L ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
  }

  const at = (fraction: number) => {
    const i = Math.min(
      visible.length - 2,
      Math.max(0, Math.round((visible.length - 1) * fraction)),
    );
    const p = visible[i]!;
    const q = visible[i + 1]!;
    return { p, angle: Math.atan2(q.y - p.y, q.x - p.x) };
  };
  const sign = at(0.8);
  // Outside of the curve = the bulge side (left of travel for a positive bend).
  const side = bend >= 0 ? 1 : -1;
  const signAt = {
    x: sign.p.x + Math.sin(sign.angle) * 12 * side,
    y: sign.p.y - Math.cos(sign.angle) * 12 * side,
  };
  const mid = at(0.5);

  return { path, start, end, signAt, mid: mid.p, midAngle: mid.angle };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test src/layout`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test
git add src/layout
git commit -m "feat(layout): add circular arc geometry for links

Co-Authored-By: <your harness's attribution line>"
```

---

### Task 4: Tidy up and the sample diagram

**Files:**

- Create: `src/layout/tidy.ts`, `src/sample/supportOverload.ts`
- Test: `src/layout/tidy.test.ts`

**Interfaces:**

- Consumes: `findLoops`, `LoopAnalysis` (analysis); `applyBatch` (commands); `createEmptyDiagram`, `Diagram`, `Position`, `compareIds` (model); grid helpers (Task 2).
- Produces: `OVERLAP_MARGIN = GRID`; `seedPositions(d, analysis) → Map<string, Point>`; `refine(d, seed, sizes) → Map<string, Point>`; `snapToGrid(centers, sizes) → Record<string, Position>`; `tidyPositions(d, analysis) → Record<string, Position>`; `tidyDiagram(d, analysis) → Diagram` (new positions, all bends removed); `SAMPLE_COMMANDS`; `buildSampleDiagram() → Diagram`.

- [ ] **Step 1: Write the failing test**

`src/layout/tidy.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { findLoops } from "@/analysis/loops";
import type { Diagram } from "@/model/schema";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { makeDiagram } from "@/test/fixtures";
import { boxRect, boxSize, rectCenter, rectsOverlap } from "./grid";
import { OVERLAP_MARGIN, tidyDiagram, tidyPositions } from "./tidy";

function overlaps(d: Diagram): string[] {
  const vars = Object.values(d.variables);
  const found: string[] = [];
  vars.forEach((v, i) =>
    vars.slice(i + 1).forEach((w) => {
      const a = boxRect(v.position, boxSize(v.name));
      const b = boxRect(w.position, boxSize(w.name));
      if (rectsOverlap(a, b, OVERLAP_MARGIN)) found.push(`${v.id}/${w.id}`);
    }),
  );
  return found;
}

/** A loop reads as a loop when its box centres, in loop order, form a simple polygon. */
function loopIsSimple(d: Diagram, variables: string[]): boolean {
  const p = variables.map((id) => {
    const v = d.variables[id]!;
    return rectCenter(boxRect(v.position, boxSize(v.name)));
  });
  const cross = (a: (typeof p)[0], b: (typeof p)[0], c: (typeof p)[0], e: (typeof p)[0]) => {
    const d1 = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const d2 = (b.x - a.x) * (e.y - a.y) - (b.y - a.y) * (e.x - a.x);
    const d3 = (e.x - c.x) * (a.y - c.y) - (e.y - c.y) * (a.x - c.x);
    const d4 = (e.x - c.x) * (b.y - c.y) - (e.y - c.y) * (b.x - c.x);
    return d1 * d2 < 0 && d3 * d4 < 0;
  };
  for (let i = 0; i < p.length; i++)
    for (let j = i + 2; j < p.length; j++) {
      if (i === 0 && j === p.length - 1) continue;
      if (cross(p[i]!, p[(i + 1) % p.length]!, p[j]!, p[(j + 1) % p.length]!)) return false;
    }
  return true;
}

const population = () =>
  makeDiagram(
    ["Population", "Births", "Deaths"],
    [
      ["Population", "Births", "+"],
      ["Births", "Population", "+"],
      ["Population", "Deaths", "+"],
      ["Deaths", "Population", "-"],
    ],
  );

const dense = () =>
  makeDiagram(
    [
      "Pressure",
      "Features",
      "Testing",
      "Quality",
      "Bugs",
      "Debt",
      "Velocity",
      "Satisfaction",
      "Support",
      "Sales",
    ],
    [
      ["Pressure", "Features", "+"],
      ["Pressure", "Testing", "-"],
      ["Testing", "Quality", "+"],
      ["Quality", "Bugs", "-"],
      ["Quality", "Debt", "-"],
      ["Features", "Debt", "+"],
      ["Debt", "Velocity", "-"],
      ["Debt", "Bugs", "+"],
      ["Velocity", "Features", "+"],
      ["Velocity", "Pressure", "-"],
      ["Features", "Satisfaction", "+"],
      ["Bugs", "Satisfaction", "-"],
      ["Bugs", "Support", "+"],
      ["Support", "Velocity", "-"],
      ["Satisfaction", "Sales", "+"],
      ["Satisfaction", "Pressure", "-"],
      ["Sales", "Support", "+"],
    ],
  );

describe("tidyPositions", () => {
  it("is deterministic", () => {
    const d = dense();
    expect(tidyPositions(d, findLoops(d))).toEqual(tidyPositions(d, findLoops(d)));
  });

  it("positions every variable, with no overlaps, starting near the origin", () => {
    for (const d of [population(), dense(), makeDiagram(["Lonely", "Island"], [])]) {
      const tidied = tidyDiagram(d, findLoops(d));
      expect(overlaps(tidied)).toEqual([]);
      const cols = Object.values(tidied.variables).map((v) => v.position.col);
      const rows = Object.values(tidied.variables).map((v) => v.position.row);
      expect(Math.min(...cols)).toBe(2);
      expect(Math.min(...rows)).toBe(2);
    }
  });

  it("draws every loop of the sample diagram as a simple polygon", () => {
    const d = buildSampleDiagram();
    for (const loop of findLoops(d).loops) expect(loopIsSimple(d, loop.variables)).toBe(true);
  });

  it("returns nothing for an empty diagram", () => {
    const d = makeDiagram([], []);
    expect(tidyPositions(d, findLoops(d))).toEqual({});
  });
});

describe("tidyDiagram", () => {
  it("resets every link bend to the default", () => {
    const d = population();
    d.links.l1!.bend = 0.6;
    expect(tidyDiagram(d, findLoops(d)).links.l1!.bend).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test src/layout/tidy.test.ts`
Expected: FAIL — cannot resolve `./tidy` and `@/sample/supportOverload`.

- [ ] **Step 3: Implement Tidy up**

`src/layout/tidy.ts`:

```ts
import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  type SimulationNodeDatum,
} from "d3-force";
import type { LoopAnalysis } from "@/analysis/loops";
import { compareIds } from "@/model/ids";
import type { Diagram, Position } from "@/model/schema";
import { boxRect, boxSize, GRID, rectsOverlap, type BoxSize, type Point } from "./grid";

/** Boxes, each grown by this margin, never intersect after Tidy up (spec §7: 1 cell). */
export const OVERLAP_MARGIN = GRID;

const FORCE_TICKS = 300;
const LINK_DISTANCE = 170;
const CHARGE = -700;

interface Node extends SimulationNodeDatum {
  id: string;
  x: number;
  y: number;
}

const centroid = (points: Point[]): Point =>
  points.length === 0
    ? { x: 0, y: 0 }
    : {
        x: points.reduce((s, p) => s + p.x, 0) / points.length,
        y: points.reduce((s, p) => s + p.y, 0) / points.length,
      };

/** Circle radius that gives each of `count` variables roughly `spacing` pixels of arc. */
const radiusFor = (count: number, spacing: number, min: number) =>
  Math.max(min, (count * spacing) / (2 * Math.PI));

/**
 * Initial centres (pixels): the longest loop on a circle in loop order; each further loop
 * (longest first) as a smaller circle attached to the variables it shares with placed
 * loops, on the side facing away from the overall centre; remaining variables next to
 * their placed neighbours. Deterministic.
 */
export function seedPositions(d: Diagram, analysis: LoopAnalysis): Map<string, Point> {
  const ids = Object.keys(d.variables).sort(compareIds);
  const placed = new Map<string, Point>();
  const loops = [...analysis.loops].sort(
    (p, q) => q.variables.length - p.variables.length || (p.key < q.key ? -1 : 1),
  );

  const placeOnCircle = (order: string[], center: Point, radius: number, startAngle: number) => {
    order.forEach((id, i) => {
      if (placed.has(id)) return;
      const angle = startAngle + (2 * Math.PI * i) / order.length;
      placed.set(id, {
        x: center.x + radius * Math.cos(angle),
        y: center.y + radius * Math.sin(angle),
      });
    });
  };

  for (const loop of loops) {
    const vars = loop.variables;
    if (vars.every((id) => placed.has(id))) continue;
    if (placed.size === 0) {
      placeOnCircle(vars, { x: 0, y: 0 }, radiusFor(vars.length, 190, 140), -Math.PI / 2);
      continue;
    }
    const shared = vars.filter((id) => placed.has(id));
    const radius = radiusFor(vars.length, 160, 110);
    const overall = centroid([...placed.values()]);
    if (shared.length === 0) {
      const maxX = Math.max(...[...placed.values()].map((p) => p.x));
      placeOnCircle(vars, { x: maxX + radius + 200, y: overall.y }, radius, -Math.PI / 2);
      continue;
    }
    const anchor = centroid(shared.map((id) => placed.get(id)!));
    let dir = { x: anchor.x - overall.x, y: anchor.y - overall.y };
    const len = Math.hypot(dir.x, dir.y);
    dir = len < 1 ? { x: 1, y: 0 } : { x: dir.x / len, y: dir.y / len };
    const center = { x: anchor.x + dir.x * radius, y: anchor.y + dir.y * radius };
    // Rotate the loop so its first shared variable sits on the side facing the anchor.
    const firstShared = vars.indexOf(shared[0]!);
    const order = [...vars.slice(firstShared), ...vars.slice(0, firstShared)];
    placeOnCircle(order, center, radius, Math.atan2(-dir.y, -dir.x));
  }

  const neighbours = (id: string) =>
    Object.values(d.links)
      .filter((l) => l.from === id || l.to === id)
      .map((l) => (l.from === id ? l.to : l.from));

  let pending = ids.filter((id) => !placed.has(id));
  while (pending.length > 0) {
    const ranked = pending
      .map((id) => ({ id, near: neighbours(id).filter((n) => placed.has(n)) }))
      .sort((p, q) => q.near.length - p.near.length || compareIds(p.id, q.id));
    const next = ranked[0]!;
    const overall = centroid([...placed.values()]);
    if (next.near.length === 0) {
      const maxY = placed.size ? Math.max(...[...placed.values()].map((p) => p.y)) : 0;
      placed.set(next.id, { x: overall.x + (placed.size % 4) * 200, y: maxY + 200 });
    } else {
      const anchor = centroid(next.near.map((n) => placed.get(n)!));
      let dir = { x: anchor.x - overall.x, y: anchor.y - overall.y };
      const len = Math.hypot(dir.x, dir.y);
      dir = len < 1 ? { x: 0, y: 1 } : { x: dir.x / len, y: dir.y / len };
      placed.set(next.id, { x: anchor.x + dir.x * 180, y: anchor.y + dir.y * 180 });
    }
    pending = pending.filter((id) => id !== next.id);
  }
  return placed;
}

/** Short deterministic force simulation that evens out spacing (spec §7 step 4). */
export function refine(
  d: Diagram,
  seed: Map<string, Point>,
  sizes: Map<string, BoxSize>,
): Map<string, Point> {
  const ids = Object.keys(d.variables).sort(compareIds);
  const nodes: Node[] = ids.map((id) => ({ id, x: seed.get(id)!.x, y: seed.get(id)!.y }));
  const links = Object.values(d.links)
    .sort((p, q) => compareIds(p.id, q.id))
    .map((l) => ({ source: l.from, target: l.to }));
  const sim = forceSimulation(nodes)
    .force(
      "link",
      forceLink<Node, { source: string; target: string }>(links)
        .id((n) => n.id)
        .distance(LINK_DISTANCE)
        .strength(0.3),
    )
    .force("charge", forceManyBody<Node>().strength(CHARGE))
    .force(
      "collide",
      forceCollide<Node>((n) => {
        const s = sizes.get(n.id)!;
        return Math.hypot(s.cols * GRID, s.rows * GRID) / 2 + GRID;
      }),
    )
    .stop();
  for (let i = 0; i < FORCE_TICKS; i++) sim.tick();
  return new Map(nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
}

/** Converts centres to grid positions and pushes boxes apart until the margin rule holds. */
export function snapToGrid(
  centers: Map<string, Point>,
  sizes: Map<string, BoxSize>,
): Record<string, Position> {
  const ids = [...centers.keys()].sort(compareIds);
  const pos: Record<string, Position> = {};
  for (const id of ids) {
    const c = centers.get(id)!;
    const s = sizes.get(id)!;
    pos[id] = {
      col: Math.round((c.x - (s.cols * GRID) / 2) / GRID),
      row: Math.round((c.y - (s.rows * GRID) / 2) / GRID),
    };
  }
  const rect = (id: string) => boxRect(pos[id]!, sizes.get(id)!);
  for (let iteration = 0; iteration < 1000; iteration++) {
    let moved = false;
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = ids[i]!;
        const b = ids[j]!;
        const ra = rect(a);
        const rb = rect(b);
        if (!rectsOverlap(ra, rb, OVERLAP_MARGIN)) continue;
        const dx = rb.x + rb.width / 2 - (ra.x + ra.width / 2);
        const dy = rb.y + rb.height / 2 - (ra.y + ra.height / 2);
        const horizontal =
          Math.abs(dx) / (ra.width + rb.width) >= Math.abs(dy) / (ra.height + rb.height);
        if (horizontal) {
          const step = dx >= 0 ? 1 : -1;
          pos[a] = { ...pos[a]!, col: pos[a]!.col - step };
          pos[b] = { ...pos[b]!, col: pos[b]!.col + step };
        } else {
          const step = dy >= 0 ? 1 : -1;
          pos[a] = { ...pos[a]!, row: pos[a]!.row - step };
          pos[b] = { ...pos[b]!, row: pos[b]!.row + step };
        }
        moved = true;
      }
    }
    if (!moved) break;
  }
  const minCol = Math.min(...ids.map((id) => pos[id]!.col));
  const minRow = Math.min(...ids.map((id) => pos[id]!.row));
  for (const id of ids)
    pos[id] = { col: pos[id]!.col - minCol + 2, row: pos[id]!.row - minRow + 2 };
  return pos;
}

/** Full Tidy up: new positions for every variable. Same input → same output. */
export function tidyPositions(d: Diagram, analysis: LoopAnalysis): Record<string, Position> {
  if (Object.keys(d.variables).length === 0) return {};
  const sizes = new Map(Object.values(d.variables).map((v) => [v.id, boxSize(v.name)]));
  return snapToGrid(refine(d, seedPositions(d, analysis), sizes), sizes);
}

/** Applies Tidy up to a diagram: new positions and every link back to the default bend. */
export function tidyDiagram(d: Diagram, analysis: LoopAnalysis): Diagram {
  const positions = tidyPositions(d, analysis);
  const variables = Object.fromEntries(
    Object.entries(d.variables).map(([id, v]) => [id, { ...v, position: positions[id]! }]),
  );
  const links = Object.fromEntries(
    Object.entries(d.links).map(([id, l]) => {
      const link = { ...l };
      delete link.bend;
      return [id, link];
    }),
  );
  return { ...d, variables, links };
}
```

- [ ] **Step 4: Implement the sample diagram**

`src/sample/supportOverload.ts`:

```ts
import { findLoops } from "@/analysis/loops";
import { applyBatch } from "@/commands/apply";
import { tidyDiagram } from "@/layout/tidy";
import { createEmptyDiagram } from "@/model/diagram";
import type { Diagram } from "@/model/schema";

const SAMPLE_ID = "5a3f6b2e-1c4d-4e8f-9a0b-2c3d4e5f6a7b";
const SAMPLE_TIME = "2026-10-06T00:00:00.000Z";

/** A small support-team system: one balancing churn loop, a burnout spiral, hiring relief. */
export const SAMPLE_COMMANDS = [
  { op: "setTitle", title: "Support overload" },
  { op: "addVariable", tempId: "t1", name: "Customers" },
  { op: "addVariable", tempId: "t2", name: "Support tickets" },
  { op: "addVariable", tempId: "t3", name: "Wait time" },
  { op: "addVariable", tempId: "t4", name: "Customer satisfaction" },
  { op: "addVariable", tempId: "t5", name: "Churn" },
  { op: "addVariable", tempId: "t6", name: "Agent stress" },
  { op: "addVariable", tempId: "t7", name: "Agent turnover" },
  { op: "addVariable", tempId: "t8", name: "Support capacity" },
  { op: "addVariable", tempId: "t9", name: "Hiring" },
  { op: "addLink", from: "t1", to: "t2", polarity: "+" },
  { op: "addLink", from: "t2", to: "t3", polarity: "+" },
  { op: "addLink", from: "t3", to: "t4", polarity: "-", delay: true },
  { op: "addLink", from: "t4", to: "t5", polarity: "-" },
  { op: "addLink", from: "t5", to: "t1", polarity: "-" },
  { op: "addLink", from: "t3", to: "t6", polarity: "+" },
  { op: "addLink", from: "t6", to: "t7", polarity: "+", delay: true },
  { op: "addLink", from: "t7", to: "t8", polarity: "-" },
  { op: "addLink", from: "t8", to: "t3", polarity: "-" },
  { op: "addLink", from: "t3", to: "t9", polarity: "+", delay: true },
  { op: "addLink", from: "t9", to: "t8", polarity: "+" },
  { op: "nameLoop", loop: ["t1", "t2", "t3", "t4", "t5"], name: "Customers walk away" },
  { op: "nameLoop", loop: ["t3", "t6", "t7", "t8"], name: "Burnout spiral" },
  { op: "nameLoop", loop: ["t3", "t9", "t8"], name: "Hiring relief" },
];

/** The sample diagram shown on the home page until editing arrives (Plan 2b). */
export function buildSampleDiagram(): Diagram {
  const empty = createEmptyDiagram({ id: SAMPLE_ID, now: SAMPLE_TIME });
  const { diagram, rejected } = applyBatch(empty, SAMPLE_COMMANDS, {
    source: "user",
    now: SAMPLE_TIME,
  });
  if (rejected.length > 0) throw new Error(`Sample diagram is invalid: ${rejected[0]!.reason}`);
  return tidyDiagram(diagram, findLoops(diagram));
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm test src/layout` (run it 3 times — results must be identical every run).
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test
git add src/layout src/sample
git commit -m "feat(layout): add deterministic loop-aware Tidy up and a sample diagram

Co-Authored-By: <your harness's attribution line>"
```

---

### Task 5: Loop markers

**Files:**

- Create: `src/layout/markers.ts`
- Test: `src/layout/markers.test.ts`

**Interfaces:**

- Consumes: `LabelledLoop` (analysis/numbering); `getOwn` (model/records); grid helpers.
- Produces: `ALWAYS_SHOW_MARKERS = 8`; `interface LoopMarker { key; label; type: "R" | "B"; name?; at: Point; clockwise: boolean }`; `loopMarkers(d, loops) → LoopMarker[]`; `visibleMarkers(markers, activeKey) → LoopMarker[]`.

- [ ] **Step 1: Write the failing test**

`src/layout/markers.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { findLoops } from "@/analysis/loops";
import { labelLoops, numberLoops } from "@/analysis/numbering";
import { makeDiagram } from "@/test/fixtures";
import { ALWAYS_SHOW_MARKERS, loopMarkers, visibleMarkers, type LoopMarker } from "./markers";

function triangle(clockwise: boolean) {
  const d = makeDiagram(
    ["A", "B", "C"],
    [
      ["A", "B", "+"],
      ["B", "C", "+"],
      ["C", "A", "+"],
    ],
  );
  d.variables.v1!.position = { col: 0, row: 0 };
  d.variables.v2!.position = clockwise ? { col: 20, row: 0 } : { col: 0, row: 20 };
  d.variables.v3!.position = { col: 20, row: 20 };
  const numbered = numberLoops(d, findLoops(d));
  return { d: numbered, loops: labelLoops(numbered, findLoops(numbered)) };
}

describe("loopMarkers", () => {
  it("places a marker at the loop centroid with its label", () => {
    const { d, loops } = triangle(true);
    const [marker] = loopMarkers(d, loops);
    expect(marker).toMatchObject({ key: "v1>v2>v3", label: "R1", type: "R" });
    expect(marker!.at.x).toBeGreaterThan(200);
    expect(marker!.at.y).toBeGreaterThan(150);
  });

  it("knows which way the loop turns on screen", () => {
    expect(loopMarkers(triangle(true).d, triangle(true).loops)[0]!.clockwise).toBe(true);
    expect(loopMarkers(triangle(false).d, triangle(false).loops)[0]!.clockwise).toBe(false);
  });

  it("nudges markers that would overlap", () => {
    const d = makeDiagram(
      ["A", "B"],
      [
        ["A", "B", "+"],
        ["B", "A", "-"],
      ],
    );
    const numbered = numberLoops(d, findLoops(d));
    const loops = labelLoops(numbered, findLoops(numbered));
    const twice = loopMarkers(numbered, [loops[0]!, { ...loops[0]!, key: "copy" }]);
    expect(twice[1]!.at.y).toBeGreaterThan(twice[0]!.at.y);
  });
});

describe("visibleMarkers", () => {
  const marker = (key: string, name?: string): LoopMarker => ({
    key,
    label: key,
    type: "R",
    at: { x: 0, y: 0 },
    clockwise: true,
    ...(name ? { name } : {}),
  });

  it("shows every marker for up to 8 loops", () => {
    const markers = Array.from({ length: ALWAYS_SHOW_MARKERS }, (_, i) => marker(`k${i}`));
    expect(visibleMarkers(markers, null)).toHaveLength(ALWAYS_SHOW_MARKERS);
  });

  it("shows only named and active markers above 8 loops", () => {
    const markers = Array.from({ length: 12 }, (_, i) =>
      marker(`k${i}`, i === 3 ? "Named" : undefined),
    );
    expect(visibleMarkers(markers, "k7").map((m) => m.key)).toEqual(["k3", "k7"]);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test src/layout/markers.test.ts`
Expected: FAIL — cannot resolve `./markers`.

- [ ] **Step 3: Implement**

`src/layout/markers.ts`:

```ts
import type { LabelledLoop } from "@/analysis/numbering";
import { getOwn } from "@/model/records";
import type { Diagram } from "@/model/schema";
import { boxRect, boxSize, rectCenter, type Point } from "./grid";

/** With this many loops or fewer, every loop shows its marker on the canvas (spec §7). */
export const ALWAYS_SHOW_MARKERS = 8;
const MARKER_SPACING = 36;
const MARKER_NUDGE = 28;

export interface LoopMarker {
  key: string;
  label: string;
  type: "R" | "B";
  name?: string;
  at: Point;
  /** Direction the loop turns on screen, for the ⟳ / ⟲ symbol. */
  clockwise: boolean;
}

/** Shoelace sum in screen coordinates (y down): positive means clockwise on screen. */
function signedArea(points: Point[]): number {
  let sum = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]!;
    sum += p.x * q.y - q.x * p.y;
  });
  return sum / 2;
}

/**
 * One marker per labelled loop at the centroid of its variables' box centres, nudged
 * down when it would sit on top of an earlier marker (loops sharing variables often
 * have nearly the same centroid).
 */
export function loopMarkers(d: Diagram, loops: readonly LabelledLoop[]): LoopMarker[] {
  const placed: Point[] = [];
  return loops.map((loop) => {
    const centers = loop.variables.map((id) => {
      const v = getOwn(d.variables, id)!;
      return rectCenter(boxRect(v.position, boxSize(v.name)));
    });
    const at = {
      x: centers.reduce((s, p) => s + p.x, 0) / centers.length,
      y: centers.reduce((s, p) => s + p.y, 0) / centers.length,
    };
    while (placed.some((p) => Math.hypot(p.x - at.x, p.y - at.y) < MARKER_SPACING)) {
      at.y += MARKER_NUDGE;
    }
    placed.push({ ...at });
    return {
      key: loop.key,
      label: loop.label,
      type: loop.type,
      ...(loop.name ? { name: loop.name } : {}),
      at,
      clockwise: signedArea(centers) >= 0,
    };
  });
}

/** Spec §7: all markers for ≤ 8 loops; otherwise only named loops and the active one. */
export function visibleMarkers(
  markers: readonly LoopMarker[],
  activeKey: string | null,
): LoopMarker[] {
  if (markers.length <= ALWAYS_SHOW_MARKERS) return [...markers];
  return markers.filter((m) => m.name !== undefined || m.key === activeKey);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test src/layout`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test
git add src/layout
git commit -m "feat(layout): add loop markers with direction and visibility rule

Co-Authored-By: <your harness's attribution line>"
```

---

### Task 6: Canvas view model

**Files:**

- Create: `src/canvas/view.ts`
- Test: `src/canvas/view.test.ts`

**Interfaces:**

- Consumes: `findLoops`, `labelLoops`, `LabelledLoop`; `arcGeometry`, `ArcGeometry`; `boxRect`, `boxSize`, `Rect`; `loopMarkers`, `LoopMarker`; `compareIds`; `Diagram`, `Polarity`; `buildSampleDiagram` (tests).
- Produces: `VariableView { id; name; lines; rect }`, `LinkView { id; from; to; polarity; delay; geometry: ArcGeometry | null; loopKeys: string[] }`, `DiagramView { variables; links; loops; markers; complete }`; `buildView(d) → DiagramView`.

- [ ] **Step 1: Write the failing test**

`src/canvas/view.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { buildView } from "./view";

describe("buildView on the sample diagram", () => {
  const view = buildView(buildSampleDiagram());

  it("has every variable and link, each link with visible geometry", () => {
    expect(view.variables).toHaveLength(9);
    expect(view.links).toHaveLength(11);
    for (const link of view.links) expect(link.geometry).not.toBeNull();
  });

  it("lists the three named loops with labels, and a marker for each", () => {
    expect(view.loops.map((l) => `${l.label} ${l.name}`)).toEqual([
      "B1 Customers walk away",
      "R1 Burnout spiral",
      "B2 Hiring relief",
    ]);
    expect(view.markers).toHaveLength(3);
    expect(view.complete).toBe(true);
  });

  it("knows which loops each link belongs to", () => {
    const waitToStress = view.links.find((l) => l.from === "v3" && l.to === "v6")!;
    const capacityToWait = view.links.find((l) => l.from === "v8" && l.to === "v3")!;
    expect(waitToStress.loopKeys).toHaveLength(1);
    expect(capacityToWait.loopKeys).toHaveLength(2);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test src/canvas`
Expected: FAIL — cannot resolve `./view`.

- [ ] **Step 3: Implement**

`src/canvas/view.ts`:

```ts
import { findLoops } from "@/analysis/loops";
import { labelLoops, type LabelledLoop } from "@/analysis/numbering";
import { arcGeometry, type ArcGeometry } from "@/layout/arc";
import { boxRect, boxSize, type Rect } from "@/layout/grid";
import { loopMarkers, type LoopMarker } from "@/layout/markers";
import { compareIds } from "@/model/ids";
import type { Diagram, Polarity } from "@/model/schema";

export interface VariableView {
  id: string;
  name: string;
  lines: string[];
  rect: Rect;
}

export interface LinkView {
  id: string;
  from: string;
  to: string;
  polarity: Polarity;
  delay: boolean;
  geometry: ArcGeometry | null;
  /** Keys of the loops this link belongs to (for highlighting). */
  loopKeys: string[];
}

export interface DiagramView {
  variables: VariableView[];
  links: LinkView[];
  loops: LabelledLoop[];
  markers: LoopMarker[];
  /** False when loop analysis hit its cap (spec §4): show "partially analysed". */
  complete: boolean;
}

/** Everything the canvas draws, derived from a diagram. Pure. */
export function buildView(d: Diagram): DiagramView {
  const analysis = findLoops(d);
  const loops = labelLoops(d, analysis);
  const variables = Object.values(d.variables)
    .sort((a, b) => compareIds(a.id, b.id))
    .map((v) => {
      const size = boxSize(v.name);
      return { id: v.id, name: v.name, lines: size.lines, rect: boxRect(v.position, size) };
    });
  const rects = new Map(variables.map((v) => [v.id, v.rect]));
  const links = Object.values(d.links)
    .sort((a, b) => compareIds(a.id, b.id))
    .map((l) => ({
      id: l.id,
      from: l.from,
      to: l.to,
      polarity: l.polarity,
      delay: l.delay,
      geometry: arcGeometry(rects.get(l.from)!, rects.get(l.to)!, l.bend),
      loopKeys: loops.filter((loop) => loop.links.includes(l.id)).map((loop) => loop.key),
    }));
  return { variables, links, loops, markers: loopMarkers(d, loops), complete: analysis.complete };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test src/canvas`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test
git add src/canvas
git commit -m "feat(canvas): derive the canvas view from a diagram

Co-Authored-By: <your harness's attribution line>"
```

---

### Task 7: Read-only canvas on the home page

**Files:**

- Create: `src/components/canvas/DiagramCanvas.tsx`, `src/components/canvas/LoopLegend.tsx`
- Modify: `src/app/page.tsx` (replace), `src/app/layout.tsx` (metadata), `src/app/globals.css` (replace)

**Interfaces:**

- Consumes: `buildView`, `LinkView` (Task 6); `GRID` (Task 2); `visibleMarkers` (Task 5); `buildSampleDiagram` (Task 4); `LabelledLoop`.
- Produces: `DiagramCanvas({ diagram })` client component; `LoopLegend` client component; home page showing the sample.

React Flow notes (v12): node and edge types are defined outside the component (stable objects). Do **not** pass `colorMode` to `<ReactFlow>` — it renders differently on the server and in the browser and causes a hydration mismatch; theming is done with React Flow's CSS variables in `globals.css`. Do not hide the React Flow attribution (`proOptions.hideAttribution` is for Pro subscribers). Edges are drawn from precomputed geometry, so the invisible `Handle`s exist only because React Flow needs them to render an edge.

This task has no unit tests (components are verified by the build and a visual check; browser tests arrive in Plan 4).

- [ ] **Step 1: Loop legend component**

`src/components/canvas/LoopLegend.tsx`:

```tsx
"use client";

import { useState } from "react";
import type { LabelledLoop } from "@/analysis/numbering";

interface Props {
  loops: LabelledLoop[];
  complete: boolean;
  names: Map<string, string>;
  active: string | null;
  pinned: string | null;
  onHover: (key: string | null) => void;
  onTogglePin: (key: string) => void;
}

/** Collapsible list of all loops; hover highlights a loop, click keeps it highlighted. */
export function LoopLegend({
  loops,
  complete,
  names,
  active,
  pinned,
  onHover,
  onTogglePin,
}: Props) {
  const [open, setOpen] = useState(true);
  return (
    <aside className="cld-legend" aria-label="Loops">
      <button
        type="button"
        className="cld-legend-toggle"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        Loops <span className="cld-legend-count">{loops.length}</span>
        <span aria-hidden>{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        <>
          {loops.length === 0 && <p className="cld-legend-empty">No loops yet.</p>}
          <ul>
            {loops.map((loop) => (
              <li key={loop.key}>
                <button
                  type="button"
                  data-type={loop.type}
                  data-active={loop.key === active || undefined}
                  aria-pressed={loop.key === pinned}
                  onMouseEnter={() => onHover(loop.key)}
                  onMouseLeave={() => onHover(null)}
                  onFocus={() => onHover(loop.key)}
                  onBlur={() => onHover(null)}
                  onClick={() => onTogglePin(loop.key)}
                >
                  <span className="cld-legend-label">{loop.label}</span>
                  <span className="cld-legend-text">
                    <strong>
                      {loop.name ?? (loop.type === "R" ? "Reinforcing loop" : "Balancing loop")}
                    </strong>
                    <small>
                      {loop.type === "R" ? "Reinforcing" : "Balancing"} ·{" "}
                      {loop.variables.map((id) => names.get(id) ?? id).join(" → ")}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {!complete && (
            <p className="cld-legend-partial">Partially analysed — this diagram is very dense.</p>
          )}
        </>
      )}
    </aside>
  );
}
```

- [ ] **Step 2: Canvas component**

`src/components/canvas/DiagramCanvas.tsx`:

```tsx
"use client";

import {
  Background,
  BackgroundVariant,
  BaseEdge,
  Controls,
  Handle,
  MarkerType,
  Panel,
  Position,
  ReactFlow,
  ViewportPortal,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useMemo, useState } from "react";
import { buildView, type LinkView } from "@/canvas/view";
import { GRID } from "@/layout/grid";
import { visibleMarkers } from "@/layout/markers";
import type { Diagram } from "@/model/schema";
import { LoopLegend } from "./LoopLegend";

type VariableNode = Node<{ lines: string[]; dimmed: boolean }, "variable">;
type ArcEdge = Edge<{ link: LinkView; state: "normal" | "active" | "dimmed" }, "arc">;

function VariableBox({ data }: NodeProps<VariableNode>) {
  return (
    <div
      className="cld-variable"
      data-dimmed={data.dimmed || undefined}
      title={data.lines.join(" ")}
    >
      <Handle type="target" position={Position.Top} className="cld-handle" isConnectable={false} />
      {data.lines.map((line, i) => (
        <span key={i}>{line}</span>
      ))}
      <Handle
        type="source"
        position={Position.Bottom}
        className="cld-handle"
        isConnectable={false}
      />
    </div>
  );
}

function ArcLink({ data, markerEnd }: EdgeProps<ArcEdge>) {
  const geometry = data?.link.geometry;
  if (!data || !geometry) return null;
  const { link, state } = data;
  const tick = (offset: number) => {
    const ux = Math.cos(geometry.midAngle);
    const uy = Math.sin(geometry.midAngle);
    const cx = geometry.mid.x + ux * offset;
    const cy = geometry.mid.y + uy * offset;
    return { x1: cx - uy * 7, y1: cy + ux * 7, x2: cx + uy * 7, y2: cy - ux * 7 };
  };
  return (
    <g className="cld-link" data-state={state}>
      <BaseEdge path={geometry.path} markerEnd={markerEnd} />
      <text
        x={geometry.signAt.x}
        y={geometry.signAt.y}
        className="cld-sign"
        data-polarity={link.polarity === "+" ? "plus" : "minus"}
        textAnchor="middle"
        dominantBaseline="central"
      >
        {link.polarity === "+" ? "+" : "−"}
      </text>
      {link.delay && (
        <g className="cld-delay">
          <line {...tick(-3)} />
          <line {...tick(3)} />
        </g>
      )}
    </g>
  );
}

const nodeTypes = { variable: VariableBox };
const edgeTypes = { arc: ArcLink };

/** Read-only canvas: variables, arc links with signs and delays, loop markers and legend. */
export function DiagramCanvas({ diagram }: { diagram: Diagram }) {
  const view = useMemo(() => buildView(diagram), [diagram]);
  const [hovered, setHovered] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const active = hovered ?? pinned;
  const activeLoop = view.loops.find((l) => l.key === active);

  const nodes: VariableNode[] = view.variables.map((v) => ({
    id: v.id,
    type: "variable",
    position: { x: v.rect.x, y: v.rect.y },
    width: v.rect.width,
    height: v.rect.height,
    draggable: false,
    selectable: false,
    data: { lines: v.lines, dimmed: !!activeLoop && !activeLoop.variables.includes(v.id) },
  }));

  const edges: ArcEdge[] = view.links.map((l) => ({
    id: l.id,
    type: "arc",
    source: l.from,
    target: l.to,
    selectable: false,
    markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: "var(--cld-link)" },
    data: {
      link: l,
      state: !active ? "normal" : l.loopKeys.includes(active) ? "active" : "dimmed",
    },
  }));

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable={false}
      fitView
      fitViewOptions={{ padding: 0.15 }}
      minZoom={0.2}
    >
      <Background variant={BackgroundVariant.Dots} gap={GRID} size={1.2} />
      <Controls showInteractive={false} />
      <ViewportPortal>
        {visibleMarkers(view.markers, active).map((m) => (
          <button
            key={m.key}
            type="button"
            className="cld-marker"
            data-type={m.type}
            data-active={m.key === active || undefined}
            style={{ transform: `translate(-50%, -50%) translate(${m.at.x}px, ${m.at.y}px)` }}
            onMouseEnter={() => setHovered(m.key)}
            onMouseLeave={() => setHovered(null)}
            onClick={() => setPinned((p) => (p === m.key ? null : m.key))}
            title={m.name ?? m.label}
          >
            {m.label} {m.clockwise ? "⟳" : "⟲"}
          </button>
        ))}
      </ViewportPortal>
      <Panel position="top-right">
        <LoopLegend
          loops={view.loops}
          complete={view.complete}
          names={new Map(view.variables.map((v) => [v.id, v.name]))}
          active={active}
          pinned={pinned}
          onHover={setHovered}
          onTogglePin={(key) => setPinned((p) => (p === key ? null : key))}
        />
      </Panel>
    </ReactFlow>
  );
}
```

- [ ] **Step 3: Home page**

Replace `src/app/page.tsx` with:

```tsx
import { DiagramCanvas } from "@/components/canvas/DiagramCanvas";
import { buildSampleDiagram } from "@/sample/supportOverload";

export default function Home() {
  const diagram = buildSampleDiagram();
  return (
    <main className="flex h-dvh flex-col">
      <header className="cld-header">
        <h1>{diagram.title}</h1>
        <p>Sample diagram · read-only preview</p>
      </header>
      <div className="min-h-0 flex-1">
        <DiagramCanvas diagram={diagram} />
      </div>
    </main>
  );
}
```

- [ ] **Step 4: Page metadata**

Apply to `src/app/layout.tsx`:

```diff
diff --git a/src/app/layout.tsx b/src/app/layout.tsx
index b9376cc..06a040d 100644
--- a/src/app/layout.tsx
+++ b/src/app/layout.tsx
@@ -13,8 +13,8 @@ const geistMono = Geist_Mono({
 });

 export const metadata: Metadata = {
-  title: "Create Next App",
-  description: "Generated by create next app",
+  title: "Causal Loop Diagram Generator",
+  description: "Turn what you observe into causal loop diagrams.",
 };

 export default function RootLayout({ children }: LayoutProps<"/">) {
```

- [ ] **Step 5: Styles**

Replace `src/app/globals.css` with:

```css
@import "tailwindcss";

:root {
  --background: #fafaf9;
  --foreground: #1c1917;
  --muted: #78716c;
  --surface: #ffffff;
  --border: #d6d3d1;
  --cld-link: #57534e;
  --cld-plus: #15803d;
  --cld-minus: #b91c1c;
  --cld-reinforcing: #1d4ed8;
  --cld-balancing: #b45309;
}

@media (prefers-color-scheme: dark) {
  :root {
    --background: #0c0a09;
    --foreground: #f5f5f4;
    --muted: #a8a29e;
    --surface: #1c1917;
    --border: #44403c;
    --cld-link: #a8a29e;
    --cld-plus: #4ade80;
    --cld-minus: #f87171;
    --cld-reinforcing: #93c5fd;
    --cld-balancing: #fbbf24;
  }
}

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --font-sans: var(--font-geist-sans);
  --font-mono: var(--font-geist-mono);
}

body {
  background: var(--background);
  color: var(--foreground);
  font-family: var(--font-geist-sans), system-ui, sans-serif;
}

.cld-header {
  display: flex;
  align-items: baseline;
  gap: 12px;
  padding: 12px 20px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
}
.cld-header h1 {
  font-size: 16px;
  font-weight: 600;
}
.cld-header p {
  font-size: 13px;
  color: var(--muted);
}

/* React Flow theming through its CSS variables (no colorMode prop: that differs between
   server and browser and causes a hydration mismatch). */
.react-flow {
  --xy-background-color: var(--background);
  --xy-background-pattern-dots-color: var(--border);
  --xy-controls-button-background-color: var(--surface);
  --xy-controls-button-background-color-hover: color-mix(
    in srgb,
    var(--foreground) 8%,
    var(--surface)
  );
  --xy-controls-button-color: var(--foreground);
  --xy-controls-button-color-hover: var(--foreground);
  --xy-controls-button-border-color: var(--border);
}

.cld-variable {
  display: flex;
  height: 100%;
  width: 100%;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border: 1.5px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  color: var(--foreground);
  font-size: 14px;
  line-height: 18px;
  text-align: center;
  transition: opacity 150ms;
}
.cld-variable[data-dimmed] {
  opacity: 0.35;
}
.cld-handle {
  opacity: 0;
  pointer-events: none;
}

.cld-link path {
  stroke: var(--cld-link);
  stroke-width: 1.6;
}
.cld-link[data-state="active"] path {
  stroke-width: 2.6;
}
.cld-link[data-state="dimmed"] {
  opacity: 0.2;
}
.cld-sign {
  font-size: 16px;
  font-weight: 700;
}
.cld-sign[data-polarity="plus"] {
  fill: var(--cld-plus);
}
.cld-sign[data-polarity="minus"] {
  fill: var(--cld-minus);
}
.cld-delay line {
  stroke: var(--cld-link);
  stroke-width: 1.8;
}

.cld-marker {
  position: absolute;
  pointer-events: all;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1.5px solid currentColor;
  background: var(--surface);
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
}
.cld-marker[data-type="R"] {
  color: var(--cld-reinforcing);
}
.cld-marker[data-type="B"] {
  color: var(--cld-balancing);
}
.cld-marker[data-active] {
  box-shadow: 0 0 0 3px color-mix(in srgb, currentColor 25%, transparent);
}

.cld-legend {
  width: 280px;
  max-height: calc(100dvh - 120px);
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.08);
  font-size: 13px;
}
.cld-legend-toggle {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  font-weight: 600;
}
.cld-legend-toggle > span[aria-hidden] {
  margin-left: auto;
}
.cld-legend-count {
  color: var(--muted);
  font-weight: 400;
}
.cld-legend ul {
  padding: 0 6px 6px;
}
.cld-legend li button {
  display: flex;
  width: 100%;
  gap: 10px;
  padding: 8px 6px;
  border-radius: 8px;
  text-align: left;
}
.cld-legend li button:hover,
.cld-legend li button[data-active] {
  background: color-mix(in srgb, var(--foreground) 6%, transparent);
}
.cld-legend-label {
  min-width: 28px;
  font-weight: 700;
}
.cld-legend li button[data-type="R"] .cld-legend-label {
  color: var(--cld-reinforcing);
}
.cld-legend li button[data-type="B"] .cld-legend-label {
  color: var(--cld-balancing);
}
.cld-legend-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.cld-legend-text small {
  color: var(--muted);
}
.cld-legend-empty,
.cld-legend-partial {
  padding: 0 12px 10px;
  color: var(--muted);
}

@media (prefers-reduced-motion: reduce) {
  .cld-variable {
    transition: none;
  }
}
```

- [ ] **Step 6: Verify build and render**

```bash
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm build
```

Expected: all pass; the build lists route `/` as static (`○`).

Then start `pnpm dev`, open http://localhost:3000 and check (report what you see, and any browser-console errors):

- the "Support overload" header; 9 rounded boxes; curved arrows with arrowheads, + / − signs and ∥ on the three delayed links;
- markers B1, R1, B2 on the canvas and a "Loops 3" legend listing _Customers walk away_, _Burnout spiral_, _Hiring relief_;
- hovering a legend entry highlights that loop's arrows and fades the rest; clicking keeps it highlighted, clicking again releases it;
- no hydration warning in the browser console.

Stop the dev server afterwards.

- [ ] **Step 7: Commit**

```bash
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test
git add src/components src/app
git commit -m "feat(canvas): show a read-only sample diagram with loop markers and legend

Co-Authored-By: <your harness's attribution line>"
```

---

## Done when

- `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm build` pass locally and in CI.
- The home page shows the sample diagram with arcs, signs, delay marks, loop markers and an interactive legend, without console errors.
- `grep -rE "from \"(react|next|@xyflow)" src/model src/analysis src/commands src/layout src/canvas src/sample` prints nothing.
