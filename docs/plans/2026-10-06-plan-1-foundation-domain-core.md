# Plan 1 — Foundation and Domain Core

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Set up the Next.js project with quality tooling and CI, and build the pure-TypeScript domain core: the diagram model, loop detection and numbering, and the edit commands.

**Architecture:** A Next.js 16 app scaffold with strict TypeScript. The domain core lives in `src/model`, `src/analysis` and `src/commands` as pure functions with no React, browser or network dependencies, so both the browser and the server can use it. zod schemas are the single source of truth for types and validation. Everything is built test-first with Vitest; fast-check property tests guard the loop logic.

**Tech Stack:** pnpm 10 · Next.js 16 · TypeScript (strict) · zod 4 · Vitest · fast-check · ESLint · Prettier · GitHub Actions.

**Spec:** `docs/specs/2026-10-06-cld-generator-v1-design.md` (read §4 Data model and §5 Edit commands before starting).

## Roadmap (this plan is 1 of 4)

| Plan                                          | Delivers                                                                                                                     |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **1. Foundation and domain core** (this plan) | Project setup, CI, data model, loop detection and numbering, edit commands                                                   |
| 2. Manual editor                              | Layout and Tidy up, store (IndexedDB, undo, tab ownership), canvas UI, loop legend, drawer, export/import, Vercel deployment |
| 3. AI conversation                            | Access code, rate limits and token budget, chat route, wire schema, prompt, streaming, chat panel, change lines, evals       |
| 4. Hardening and launch                       | Security headers and CSP, Sentry, privacy text, full E2E suite, preview protection, accessibility pass                       |

## Global Constraints

- Package manager: **pnpm** (never npm or yarn). Node **24** in CI.
- Next.js **16** (App Router, `src/` directory, import alias `@/*`).
- TypeScript `strict: true` and `noUncheckedIndexedAccess: true`.
- `src/model`, `src/analysis`, `src/commands` must not import React, Next.js, browser APIs or network code.
- IDs: variables `v1, v2, …`, links `l1, l2, …`, temp IDs `t1, t2, …`; never reused. Numeric ordering (`v2` < `v10`).
- Caps (spec §4): 60 variables, 150 links, names/loop names/title ≤ 80 chars, description/explanation ≤ 500, context ≤ 1,000, chat message ≤ 4,000, request body ≤ 64 KB, chat log 500 entries, loop entries 500, loop enumeration 200 loops / 100,000 search steps, undo 100 steps.
- Name normalisation: NFC, trim, collapse internal whitespace; uniqueness is case-insensitive.
- Loop type: R if an even number of `-` links, B if odd. Never decided by the AI.
- Tests live next to the code as `*.test.ts`. Every task ends with `pnpm typecheck && pnpm lint && pnpm test` passing.
- Commit messages: conventional style (`feat:`, `test:`, `chore:`), ending with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- `Resources/` and `spikes/` stay git-ignored.

## File structure

```
src/
  model/
    caps.ts            caps constants
    ids.ts             id patterns, numeric id ordering
    names.ts           name normalisation and comparison keys
    result.ts          Result type, zod issue formatting
    stable.ts          order-independent deep equality
    schema.ts          zod schemas + inferred types (Diagram, ChatEntry, …)
    invariants.ts      cross-field diagram checks (used by schema)
    diagram.ts         createEmptyDiagram, DEFAULT_TITLE
    migrations.ts      versioned migrations + parseDiagram
  analysis/
    canonical.ts       canonical loop keys
    loops.ts           deterministic loop enumeration, loop type
    numbering.ts       stable loop numbers, labels
  commands/
    schema.ts          domain command schema
    summary.ts         change summary (record and loop diffs)
    apply.ts           applyBatch: validation + application
  test/
    fixtures.ts        test helpers (makeDiagram, fixed ids/times)
.github/workflows/ci.yml
.github/dependabot.yml
vitest.config.ts
.prettierrc.json, .prettierignore, .nvmrc
```

---

### Task 1: Project scaffold, tooling and CI

**Files:**

- Create (via scaffold): Next.js 16 app files at the repo root (`package.json`, `src/app/*`, `tsconfig.json`, `eslint.config.mjs`, `next.config.ts`, …)
- Modify: `.gitignore`, `tsconfig.json`, `eslint.config.mjs`, `package.json`, `pnpm-workspace.yaml`
- Create: `vitest.config.ts`, `.prettierrc.json`, `.prettierignore`, `.nvmrc`, `.github/workflows/ci.yml`, `.github/dependabot.yml`, `src/sanity.test.ts`

**Interfaces:**

- Produces: scripts `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`; alias `@/` → `src/`.

- [ ] **Step 1: Scaffold into a temporary folder** (the repo root is not empty, so `create-next-app` cannot run there directly)

```bash
rm -rf /tmp/cld-scaffold
pnpm create next-app@latest /tmp/cld-scaffold --ts --eslint --tailwind --app --src-dir --import-alias "@/*" --use-pnpm --yes
```

Expected: "Success! Created cld-scaffold". If prompted for anything else, accept the default.

- [ ] **Step 2: Copy the scaffold into the repo, keeping our ignore rules**

```bash
cp .gitignore /tmp/cld-our-gitignore
rsync -a --exclude .git --exclude node_modules /tmp/cld-scaffold/ ./
cat /tmp/cld-our-gitignore >> .gitignore
pnpm install
pnpm list next
```

Expected: `next 16.x.x`. If the major version is not 16, stop and report.

- [ ] **Step 3: Tighten TypeScript**

In `tsconfig.json`, inside `compilerOptions`, make sure these are present:

```json
"strict": true,
"noUncheckedIndexedAccess": true,
```

- [ ] **Step 4: Add dependencies**

```bash
pnpm add zod
pnpm add -D vitest fast-check prettier eslint-config-prettier
```

Then check zod's major version: `pnpm list zod` must show `4.x`.

- [ ] **Step 5: Supply-chain settings**

Add to `pnpm-workspace.yaml` (create the file if it does not exist; keep any `onlyBuiltDependencies` entries the scaffold created):

```yaml
minimumReleaseAge: 4320
```

(4320 minutes = 3 days before a newly published package version can be installed. pnpm 10 already blocks install scripts unless a package is listed in `onlyBuiltDependencies`.)

- [ ] **Step 6: Vitest config**

Create `vitest.config.ts`:

```ts
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
```

- [ ] **Step 7: Scripts**

In `package.json` `scripts`, set (keep `dev`, `build`, `start` from the scaffold):

```json
"typecheck": "tsc --noEmit",
"lint": "eslint .",
"test": "vitest run",
"test:watch": "vitest",
"format": "prettier --write ."
```

- [ ] **Step 8: Prettier and ESLint**

Create `.prettierrc.json`:

```json
{ "printWidth": 100 }
```

Create `.prettierignore`:

```
.next
node_modules
pnpm-lock.yaml
Resources
spikes
```

Replace `eslint.config.mjs` with:

```js
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "spikes/**", "Resources/**"]),
]);

export default eslintConfig;
```

If the scaffold's original file imported different module names, keep its imports and only add the `prettier` import, the `prettier` entry and the two extra ignores.

- [ ] **Step 9: Sanity test**

Create `src/sanity.test.ts`:

```ts
import { describe, expect, it } from "vitest";

describe("toolchain", () => {
  it("runs TypeScript tests", () => {
    const sum: number = 1 + 1;
    expect(sum).toBe(2);
  });
});
```

- [ ] **Step 10: Node version, CI and Dependabot**

Create `.nvmrc`:

```
24
```

Create `.github/workflows/ci.yml`:

```yaml
name: CI
on:
  pull_request:
  push:
    branches: [main]
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version-file: .nvmrc
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm typecheck
      - run: pnpm lint
      - run: pnpm test
      - run: pnpm build
```

Add `"packageManager"` to `package.json` so `pnpm/action-setup` knows the version:

```bash
pnpm pkg set packageManager="pnpm@$(pnpm -v)"
```

Create `.github/dependabot.yml`:

```yaml
version: 2
updates:
  - package-ecosystem: npm
    directory: /
    schedule:
      interval: weekly
    groups:
      all-dependencies:
        patterns: ["*"]
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: monthly
```

- [ ] **Step 11: Verify everything passes**

```bash
pnpm typecheck && pnpm lint && pnpm test && pnpm build
```

Expected: all four succeed; Vitest reports 1 passed test.

- [ ] **Step 12: Commit**

```bash
git add -A
git status --short   # confirm Resources/ and spikes/ are NOT listed
git commit -m "chore: scaffold Next.js 16 app with strict TypeScript, Vitest, Prettier and CI

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Model primitives — caps, ids, names, result, stable equality

**Files:**

- Create: `src/model/caps.ts`, `src/model/ids.ts`, `src/model/names.ts`, `src/model/result.ts`, `src/model/stable.ts`
- Test: `src/model/ids.test.ts`, `src/model/names.test.ts`, `src/model/stable.test.ts`

**Interfaces:**

- Produces:
  - `CAPS` (readonly object, keys listed in Step 3)
  - `VAR_ID`, `LINK_ID`, `TEMP_ID`, `LOOP_LABEL: RegExp`; `idNumber(id: string): number`; `compareIds(a: string, b: string): number`
  - `normalizeName(name: string): string`; `nameKey(name: string): string`
  - `type Result<T>`; `ok<T>(value: T): Result<T>`; `err<T = never>(error: string): Result<T>`; `formatIssues(error: ZodError): string`
  - `canonicalJson(value: unknown): string`; `stableEqual(a: unknown, b: unknown): boolean`

- [ ] **Step 1: Write the failing tests**

`src/model/ids.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { compareIds, idNumber, LINK_ID, LOOP_LABEL, TEMP_ID, VAR_ID } from "./ids";

describe("ids", () => {
  it("matches the id patterns", () => {
    expect(VAR_ID.test("v1")).toBe(true);
    expect(VAR_ID.test("v10")).toBe(true);
    expect(VAR_ID.test("v0")).toBe(false);
    expect(VAR_ID.test("l1")).toBe(false);
    expect(LINK_ID.test("l7")).toBe(true);
    expect(TEMP_ID.test("t3")).toBe(true);
    expect(TEMP_ID.test("v3")).toBe(false);
    expect(LOOP_LABEL.test("R2")).toBe(true);
    expect(LOOP_LABEL.test("B10")).toBe(true);
    expect(LOOP_LABEL.test("X1")).toBe(false);
  });

  it("orders ids numerically, not alphabetically", () => {
    expect(["v10", "v2", "v1"].sort(compareIds)).toEqual(["v1", "v2", "v10"]);
  });

  it("extracts the number and rejects malformed ids", () => {
    expect(idNumber("l42")).toBe(42);
    expect(() => idNumber("vx")).toThrow();
  });
});
```

`src/model/names.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { nameKey, normalizeName } from "./names";

describe("names", () => {
  it("trims and collapses whitespace", () => {
    expect(normalizeName("  Wait \n  time ")).toBe("Wait time");
  });

  it("normalises to NFC so accented names compare equal", () => {
    const decomposed = "Kwaliteit van de één";
    expect(normalizeName(decomposed)).toBe("Kwaliteit van de één");
  });

  it("builds case-insensitive comparison keys", () => {
    expect(nameKey("Wait Time")).toBe(nameKey(" wait   time"));
  });
});
```

`src/model/stable.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { canonicalJson, stableEqual } from "./stable";

describe("stable equality", () => {
  it("ignores object key order", () => {
    expect(stableEqual({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1 })).toBe(true);
  });

  it("respects array order and values", () => {
    expect(stableEqual([1, 2], [2, 1])).toBe(false);
    expect(stableEqual({ a: 1 }, { a: 2 })).toBe(false);
  });

  it("produces the same string for equal values", () => {
    expect(canonicalJson({ z: [1, { y: 1, x: 2 }] })).toBe('{"z":[1,{"x":2,"y":1}]}');
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm test src/model`
Expected: FAIL — cannot resolve `./ids`, `./names`, `./stable`.

- [ ] **Step 3: Implement**

`src/model/caps.ts`:

```ts
export const CAPS = {
  variables: 60,
  links: 150,
  nameLength: 80,
  loopNameLength: 80,
  titleLength: 80,
  descriptionLength: 500,
  explanationLength: 500,
  contextLength: 1_000,
  chatMessageLength: 4_000,
  requestBodyBytes: 64 * 1024,
  chatEntries: 500,
  loopEntries: 500,
  maxLoops: 200,
  maxLoopSearchSteps: 100_000,
  undoSteps: 100,
} as const;
```

`src/model/ids.ts`:

```ts
export const VAR_ID = /^v[1-9]\d*$/;
export const LINK_ID = /^l[1-9]\d*$/;
export const TEMP_ID = /^t[1-9]\d*$/;
export const LOOP_LABEL = /^[RB][1-9]\d*$/;

/** The numeric part of an id such as "v12" or "l3". */
export function idNumber(id: string): number {
  const n = Number(id.slice(1));
  if (!Number.isInteger(n) || n < 1) throw new Error(`Not a numbered id: ${id}`);
  return n;
}

/** Sort comparator: numeric order, so "v2" comes before "v10". */
export function compareIds(a: string, b: string): number {
  return idNumber(a) - idNumber(b);
}
```

`src/model/names.ts`:

```ts
/** Canonical form for storing a name: NFC, trimmed, single spaces. */
export function normalizeName(name: string): string {
  return name.normalize("NFC").trim().replace(/\s+/g, " ");
}

/** Key for uniqueness checks: normalised and case-insensitive. */
export function nameKey(name: string): string {
  return normalizeName(name).toLowerCase();
}
```

`src/model/result.ts`:

```ts
import type { ZodError } from "zod";

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const err = <T = never>(error: string): Result<T> => ({ ok: false, error });

/** One readable line per zod issue, e.g. "variables.v1.name: Too big". */
export function formatIssues(error: ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.length ? issue.path.join(".") : "value"}: ${issue.message}`)
    .join("; ");
}
```

`src/model/stable.ts`:

```ts
/** JSON with object keys sorted, so equal values always give the same string. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const body = Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(",");
    return `{${body}}`;
  }
  return JSON.stringify(value);
}

export function stableEqual(a: unknown, b: unknown): boolean {
  return canonicalJson(a) === canonicalJson(b);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test src/model`
Expected: PASS (all tests in the three files).

- [ ] **Step 5: Full check and commit**

```bash
pnpm typecheck && pnpm lint && pnpm test
git add src/model
git commit -m "feat(model): add caps, id ordering, name normalisation and stable equality

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Diagram schema, invariants and empty diagram

**Files:**

- Create: `src/model/schema.ts`, `src/model/invariants.ts`, `src/model/diagram.ts`, `src/test/fixtures.ts`
- Test: `src/model/schema.test.ts`

**Interfaces:**

- Consumes: `CAPS`, `VAR_ID`, `LINK_ID`, `idNumber`, `nameKey` (Task 2).
- Produces:
  - Schemas: `polaritySchema`, `positionSchema`, `variableSchema`, `linkSchema`, `loopEntrySchema`, `countersSchema`, `diagramSchema`, `chatEntrySchema`
  - Types: `Polarity`, `Position`, `Variable`, `Link`, `LoopEntry`, `Counters`, `Diagram`, `ChatEntry`
  - `checkInvariants(d: Diagram): string[]`
  - `DEFAULT_TITLE = "Untitled diagram"`; `createEmptyDiagram(opts: { id: string; now: string; title?: string }): Diagram`
  - Test helpers: `FIXED_ID`, `T0`, `T1`, `makeDiagram(names: string[], links: Array<[from: string, to: string, polarity: Polarity, delay?: boolean]>): Diagram`

- [ ] **Step 1: Write the test helpers**

`src/test/fixtures.ts`:

```ts
import { createEmptyDiagram } from "@/model/diagram";
import type { Diagram, Polarity } from "@/model/schema";

export const FIXED_ID = "00000000-0000-4000-8000-000000000000";
export const T0 = "2026-01-01T00:00:00.000Z";
export const T1 = "2026-01-01T00:01:00.000Z";

/**
 * Builds a diagram directly, bypassing commands. Variables get ids v1..vn in the
 * order given; links get l1..lm and refer to variables by name.
 */
export function makeDiagram(
  names: string[],
  links: Array<[from: string, to: string, polarity: Polarity, delay?: boolean]>,
): Diagram {
  const d = createEmptyDiagram({ id: FIXED_ID, now: T0 });
  const idByName = new Map<string, string>();
  names.forEach((name, i) => {
    const id = `v${i + 1}`;
    idByName.set(name, id);
    d.variables[id] = { id, name, position: { col: i * 6, row: 0 } };
  });
  links.forEach(([from, to, polarity, delay], i) => {
    const id = `l${i + 1}`;
    const fromId = idByName.get(from);
    const toId = idByName.get(to);
    if (!fromId || !toId) throw new Error(`Unknown variable in link ${from} -> ${to}`);
    d.links[id] = { id, from: fromId, to: toId, polarity, delay: delay ?? false };
  });
  d.counters.nextVariable = names.length + 1;
  d.counters.nextLink = links.length + 1;
  return d;
}
```

- [ ] **Step 2: Write the failing tests**

`src/model/schema.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { FIXED_ID, makeDiagram, T0 } from "@/test/fixtures";
import { createEmptyDiagram, DEFAULT_TITLE } from "./diagram";
import { checkInvariants } from "./invariants";
import { chatEntrySchema, diagramSchema } from "./schema";

describe("diagram schema", () => {
  it("accepts a new empty diagram", () => {
    const d = createEmptyDiagram({ id: FIXED_ID, now: T0 });
    expect(d.title).toBe(DEFAULT_TITLE);
    expect(d.titleSetByUser).toBe(false);
    expect(d.counters).toEqual({ nextVariable: 1, nextLink: 1, nextR: 1, nextB: 1 });
    expect(diagramSchema.safeParse(d).success).toBe(true);
  });

  it("accepts a valid populated diagram", () => {
    const d = makeDiagram(
      ["Births", "Population"],
      [
        ["Births", "Population", "+"],
        ["Population", "Births", "+"],
      ],
    );
    expect(diagramSchema.safeParse(d).success).toBe(true);
  });

  it("rejects names longer than 80 characters", () => {
    const d = makeDiagram(["x".repeat(81)], []);
    expect(diagramSchema.safeParse(d).success).toBe(false);
  });

  it("rejects bends outside -1..1", () => {
    const d = makeDiagram(["A", "B"], [["A", "B", "+"]]);
    d.links.l1!.bend = 1.5;
    expect(diagramSchema.safeParse(d).success).toBe(false);
  });
});

describe("invariants", () => {
  it("reports more than 60 variables", () => {
    const names = Array.from({ length: 61 }, (_, i) => `Var ${i + 1}`);
    expect(checkInvariants(makeDiagram(names, []))).toContainEqual(
      expect.stringContaining("too many variables"),
    );
  });

  it("reports duplicate names, ignoring case and spacing", () => {
    const issues = checkInvariants(makeDiagram(["Wait time", "wait  TIME"], []));
    expect(issues).toContainEqual(expect.stringContaining("duplicate name"));
  });

  it("reports self-links, duplicate pairs and dangling links", () => {
    const d = makeDiagram(["A", "B"], [["A", "B", "+"]]);
    d.links.l2 = { id: "l2", from: "v1", to: "v1", polarity: "+", delay: false };
    d.links.l3 = { id: "l3", from: "v1", to: "v2", polarity: "-", delay: false };
    d.links.l4 = { id: "l4", from: "v1", to: "v9", polarity: "+", delay: false };
    d.counters.nextLink = 5;
    const issues = checkInvariants(d);
    expect(issues).toContainEqual(expect.stringContaining("links to itself"));
    expect(issues).toContainEqual(expect.stringContaining("duplicates"));
    expect(issues).toContainEqual(expect.stringContaining("missing variable"));
  });

  it("reports ids at or above their counter and key/id mismatches", () => {
    const d = makeDiagram(["A"], []);
    d.counters.nextVariable = 1;
    expect(checkInvariants(d)).toContainEqual(expect.stringContaining("counter"));
    const e = makeDiagram(["A"], []);
    e.variables.v5 = { ...e.variables.v1!, id: "v1" };
    expect(checkInvariants(e)).toContainEqual(expect.stringContaining("does not match"));
  });

  it("is applied by diagramSchema", () => {
    const d = makeDiagram(["A", "a"], []);
    expect(diagramSchema.safeParse(d).success).toBe(false);
  });
});

describe("chat entry schema", () => {
  it("accepts a valid entry", () => {
    expect(
      chatEntrySchema.safeParse({ id: FIXED_ID, ts: T0, role: "app", text: "New loop: R1" })
        .success,
    ).toBe(true);
  });
});
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `pnpm test src/model/schema.test.ts`
Expected: FAIL — cannot resolve `./diagram`, `./invariants`, `./schema`.

- [ ] **Step 4: Implement**

`src/model/schema.ts`:

```ts
import { z } from "zod";
import { CAPS } from "./caps";
import { LINK_ID, VAR_ID } from "./ids";
import { checkInvariants } from "./invariants";

export const varIdSchema = z.string().regex(VAR_ID);
export const linkIdSchema = z.string().regex(LINK_ID);
export const polaritySchema = z.enum(["+", "-"]);
export const positionSchema = z.object({ col: z.number().int(), row: z.number().int() });

export const variableSchema = z.object({
  id: varIdSchema,
  name: z.string().min(1).max(CAPS.nameLength),
  description: z.string().max(CAPS.descriptionLength).optional(),
  position: positionSchema,
});

export const linkSchema = z.object({
  id: linkIdSchema,
  from: varIdSchema,
  to: varIdSchema,
  polarity: polaritySchema,
  delay: z.boolean(),
  explanation: z.string().max(CAPS.explanationLength).optional(),
  bend: z.number().min(-1).max(1).optional(),
});

export const loopEntrySchema = z.object({
  numbers: z.object({
    R: z.number().int().positive().optional(),
    B: z.number().int().positive().optional(),
  }),
  name: z.string().min(1).max(CAPS.loopNameLength).optional(),
});

export const countersSchema = z.object({
  nextVariable: z.number().int().positive(),
  nextLink: z.number().int().positive(),
  nextR: z.number().int().positive(),
  nextB: z.number().int().positive(),
});

const diagramShape = z.object({
  schemaVersion: z.literal(1),
  id: z.uuid(),
  title: z.string().min(1).max(CAPS.titleLength),
  titleSetByUser: z.boolean(),
  context: z.string().max(CAPS.contextLength),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  counters: countersSchema,
  variables: z.record(z.string(), variableSchema),
  links: z.record(z.string(), linkSchema),
  loops: z.record(z.string(), loopEntrySchema),
});

/** Full diagram validation: shape plus cross-field invariants. */
export const diagramSchema = diagramShape.superRefine((diagram, ctx) => {
  for (const message of checkInvariants(diagram)) ctx.addIssue({ code: "custom", message });
});

export const chatEntrySchema = z.object({
  id: z.uuid(),
  ts: z.iso.datetime(),
  role: z.enum(["user", "assistant", "app"]),
  text: z.string(),
  changeSetId: z.string().optional(),
  undone: z.boolean().optional(),
});

export type Polarity = z.infer<typeof polaritySchema>;
export type Position = z.infer<typeof positionSchema>;
export type Variable = z.infer<typeof variableSchema>;
export type Link = z.infer<typeof linkSchema>;
export type LoopEntry = z.infer<typeof loopEntrySchema>;
export type Counters = z.infer<typeof countersSchema>;
export type Diagram = z.infer<typeof diagramShape>;
export type ChatEntry = z.infer<typeof chatEntrySchema>;
```

`src/model/invariants.ts`:

```ts
import { CAPS } from "./caps";
import { idNumber } from "./ids";
import { nameKey } from "./names";
import type { Diagram } from "./schema";

/** Cross-field rules a diagram must satisfy. Returns one message per problem. */
export function checkInvariants(d: Diagram): string[] {
  const issues: string[] = [];
  const variables = Object.entries(d.variables);
  const links = Object.entries(d.links);

  if (variables.length > CAPS.variables) {
    issues.push(`too many variables (${variables.length} > ${CAPS.variables})`);
  }
  if (links.length > CAPS.links) {
    issues.push(`too many links (${links.length} > ${CAPS.links})`);
  }

  const owners = new Map<string, string>();
  for (const [key, variable] of variables) {
    if (key !== variable.id) issues.push(`variable key ${key} does not match id ${variable.id}`);
    if (idNumber(variable.id) >= d.counters.nextVariable) {
      issues.push(`variable ${variable.id} is not below its counter`);
    }
    const owner = owners.get(nameKey(variable.name));
    if (owner) issues.push(`duplicate name "${variable.name}" (${owner}, ${variable.id})`);
    else owners.set(nameKey(variable.name), variable.id);
  }

  const pairs = new Map<string, string>();
  for (const [key, link] of links) {
    if (key !== link.id) issues.push(`link key ${key} does not match id ${link.id}`);
    if (idNumber(link.id) >= d.counters.nextLink) {
      issues.push(`link ${link.id} is not below its counter`);
    }
    if (!d.variables[link.from] || !d.variables[link.to]) {
      issues.push(`link ${link.id} references a missing variable`);
    }
    if (link.from === link.to) issues.push(`link ${link.id} links to itself`);
    const pair = `${link.from}>${link.to}`;
    const existing = pairs.get(pair);
    if (existing) issues.push(`link ${link.id} duplicates ${existing}`);
    else pairs.set(pair, link.id);
  }

  return issues;
}
```

`src/model/diagram.ts`:

```ts
import type { Diagram } from "./schema";

export const DEFAULT_TITLE = "Untitled diagram";

export function createEmptyDiagram(opts: { id: string; now: string; title?: string }): Diagram {
  return {
    schemaVersion: 1,
    id: opts.id,
    title: opts.title ?? DEFAULT_TITLE,
    titleSetByUser: false,
    context: "",
    createdAt: opts.now,
    updatedAt: opts.now,
    counters: { nextVariable: 1, nextLink: 1, nextR: 1, nextB: 1 },
    variables: {},
    links: {},
    loops: {},
  };
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm test src/model`
Expected: PASS.

- [ ] **Step 6: Full check and commit**

```bash
pnpm typecheck && pnpm lint && pnpm test
git add src/model src/test
git commit -m "feat(model): add diagram schema, invariants and empty diagram factory

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Migrations and diagram parsing

**Files:**

- Create: `src/model/migrations.ts`
- Test: `src/model/migrations.test.ts`

**Interfaces:**

- Consumes: `diagramSchema`, `Diagram` (Task 3); `Result`, `ok`, `err`, `formatIssues` (Task 2).
- Produces: `CURRENT_SCHEMA_VERSION = 1`; `parseDiagram(raw: unknown): Result<Diagram>` — runs migrations up to the current version, then full validation. Used later by storage loading and JSON import.

- [ ] **Step 1: Write the failing tests**

`src/model/migrations.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { makeDiagram } from "@/test/fixtures";
import { CURRENT_SCHEMA_VERSION, parseDiagram } from "./migrations";

describe("parseDiagram", () => {
  it("accepts a current-version diagram", () => {
    const d = makeDiagram(["A", "B"], [["A", "B", "+"]]);
    const result = parseDiagram(JSON.parse(JSON.stringify(d)));
    expect(result).toEqual({ ok: true, value: d });
  });

  it("rejects non-objects", () => {
    expect(parseDiagram("hello")).toEqual({ ok: false, error: "not a diagram object" });
    expect(parseDiagram(null).ok).toBe(false);
  });

  it("rejects a missing or invalid schemaVersion", () => {
    const d: Record<string, unknown> = { ...makeDiagram([], []) };
    delete d.schemaVersion;
    expect(parseDiagram(d)).toEqual({ ok: false, error: "missing or invalid schemaVersion" });
  });

  it("rejects diagrams from a newer version", () => {
    const d = { ...makeDiagram([], []), schemaVersion: CURRENT_SCHEMA_VERSION + 1 };
    const result = parseDiagram(d);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("newer version");
  });

  it("reports validation problems with their path", () => {
    const d = makeDiagram(["A"], []);
    d.variables.v1!.name = "";
    const result = parseDiagram(d);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("variables.v1.name");
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm test src/model/migrations.test.ts`
Expected: FAIL — cannot resolve `./migrations`.

- [ ] **Step 3: Implement**

`src/model/migrations.ts`:

```ts
import { err, formatIssues, ok, type Result } from "./result";
import { diagramSchema, type Diagram } from "./schema";

export const CURRENT_SCHEMA_VERSION = 1;

type RawDiagram = Record<string, unknown>;

/**
 * migrations[n] upgrades a version-n diagram to version n+1.
 * Add an entry here whenever schemaVersion is increased.
 */
const migrations: Record<number, (raw: RawDiagram) => RawDiagram> = {};

/** Upgrades and validates untrusted diagram data (storage or import). */
export function parseDiagram(raw: unknown): Result<Diagram> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return err("not a diagram object");
  }
  let current = raw as RawDiagram;
  const declared = current.schemaVersion;
  if (typeof declared !== "number" || !Number.isInteger(declared) || declared < 1) {
    return err("missing or invalid schemaVersion");
  }
  if (declared > CURRENT_SCHEMA_VERSION) {
    return err(`this diagram was made by a newer version of the app (schema ${declared})`);
  }
  let version: number = declared;
  while (version < CURRENT_SCHEMA_VERSION) {
    const migrate = migrations[version];
    if (!migrate) return err(`no migration from schema ${version}`);
    current = migrate(current);
    const next = current.schemaVersion;
    if (typeof next !== "number" || next <= version) return err(`migration from ${version} failed`);
    version = next;
  }
  const parsed = diagramSchema.safeParse(current);
  return parsed.success ? ok(parsed.data) : err(formatIssues(parsed.error));
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test src/model`
Expected: PASS.

- [ ] **Step 5: Full check and commit**

```bash
pnpm typecheck && pnpm lint && pnpm test
git add src/model
git commit -m "feat(model): add versioned migrations and diagram parsing

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Loop enumeration and canonical keys

**Files:**

- Create: `src/analysis/canonical.ts`, `src/analysis/loops.ts`
- Test: `src/analysis/loops.test.ts`

**Interfaces:**

- Consumes: `Diagram`, `Link`, `Polarity` (Task 3); `CAPS`, `compareIds`, `idNumber` (Task 2); `makeDiagram` (Task 3).
- Produces:
  - `canonicalKey(variables: readonly string[]): string` — rotation starting at the lowest numeric id, joined with `>`
  - `type LoopType = "R" | "B"`
  - `interface Loop { key: string; variables: string[]; links: string[]; type: LoopType }`
  - `interface LoopAnalysis { loops: Loop[]; complete: boolean }`
  - `interface LoopLimits { maxLoops: number; maxSteps: number }`
  - `loopType(polarities: readonly Polarity[]): LoopType`
  - `findLoops(d: Diagram, limits?: LoopLimits): LoopAnalysis`

- [ ] **Step 1: Write the failing tests**

`src/analysis/loops.test.ts`:

```ts
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Diagram, Polarity } from "@/model/schema";
import { makeDiagram } from "@/test/fixtures";
import { canonicalKey } from "./canonical";
import { findLoops, loopType } from "./loops";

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

/** Complete directed graph on n variables (every ordered pair linked). */
function complete(n: number): Diagram {
  const names = Array.from({ length: n }, (_, i) => `V${i + 1}`);
  const links: Array<[string, string, Polarity]> = [];
  for (const a of names) for (const b of names) if (a !== b) links.push([a, b, "+"]);
  return makeDiagram(names, links);
}

describe("canonicalKey", () => {
  it("rotates to start at the lowest numeric id", () => {
    expect(canonicalKey(["v10", "v2", "v5"])).toBe("v2>v5>v10");
    expect(canonicalKey(["v2", "v5", "v10"])).toBe("v2>v5>v10");
  });
});

describe("loopType", () => {
  it("is B for an odd number of negative links, R otherwise", () => {
    expect(loopType(["+", "+"])).toBe("R");
    expect(loopType(["+", "-"])).toBe("B");
    expect(loopType(["-", "-"])).toBe("R");
  });
});

describe("findLoops", () => {
  it("finds nothing in a diagram without cycles", () => {
    expect(findLoops(makeDiagram(["A", "B"], [["A", "B", "+"]]))).toEqual({
      loops: [],
      complete: true,
    });
  });

  it("finds the population loops with keys, links and types", () => {
    expect(findLoops(population())).toEqual({
      loops: [
        { key: "v1>v2", variables: ["v1", "v2"], links: ["l1", "l2"], type: "R" },
        { key: "v1>v3", variables: ["v1", "v3"], links: ["l3", "l4"], type: "B" },
      ],
      complete: true,
    });
  });

  it("finds every elementary cycle of complete graphs", () => {
    expect(findLoops(complete(3)).loops).toHaveLength(5);
    expect(findLoops(complete(4)).loops).toHaveLength(20);
  });

  it("stops at the loop cap and reports an incomplete analysis", () => {
    const result = findLoops(complete(6)); // 409 loops exist
    expect(result.loops).toHaveLength(200);
    expect(result.complete).toBe(false);
  });

  it("stops at the step cap", () => {
    const result = findLoops(complete(4), { maxLoops: 200, maxSteps: 5 });
    expect(result.complete).toBe(false);
  });

  it("does not depend on the insertion order of records", () => {
    const d = population();
    const reversed: Diagram = {
      ...d,
      variables: Object.fromEntries(Object.entries(d.variables).reverse()),
      links: Object.fromEntries(Object.entries(d.links).reverse()),
    };
    expect(findLoops(reversed)).toEqual(findLoops(d));
  });
});

// ---------- property tests ----------

const graphArb = fc.integer({ min: 2, max: 7 }).chain((n) =>
  fc
    .uniqueArray(
      fc.record({
        from: fc.integer({ min: 1, max: n }),
        to: fc.integer({ min: 1, max: n }),
        polarity: fc.constantFrom<Polarity>("+", "-"),
      }),
      { selector: (l) => `${l.from}>${l.to}`, maxLength: 18 },
    )
    .map((links) => {
      const names = Array.from({ length: n }, (_, i) => `Var ${i + 1}`);
      return makeDiagram(
        names,
        links
          .filter((l) => l.from !== l.to)
          .map((l) => [`Var ${l.from}`, `Var ${l.to}`, l.polarity] as [string, string, Polarity]),
      );
    }),
);

describe("findLoops properties", () => {
  it("returns valid, unique, canonical loops with the right type", () => {
    fc.assert(
      fc.property(graphArb, (d) => {
        const { loops } = findLoops(d);
        const keys = new Set<string>();
        for (const loop of loops) {
          expect(keys.has(loop.key)).toBe(false);
          keys.add(loop.key);
          expect(loop.key).toBe(canonicalKey(loop.variables));
          expect(loop.links).toHaveLength(loop.variables.length);
          const polarities: Polarity[] = [];
          loop.variables.forEach((from, i) => {
            const to = loop.variables[(i + 1) % loop.variables.length]!;
            const link = d.links[loop.links[i]!]!;
            expect(link.from).toBe(from);
            expect(link.to).toBe(to);
            polarities.push(link.polarity);
          });
          const negatives = polarities.filter((p) => p === "-").length;
          expect(loop.type).toBe(negatives % 2 === 1 ? "B" : "R");
        }
      }),
    );
  });

  it("gives the same canonical key for every rotation", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.integer({ min: 1, max: 99 }), { minLength: 2, maxLength: 8 }),
        fc.nat(),
        (numbers, shift) => {
          const ids = numbers.map((n) => `v${n}`);
          const k = shift % ids.length;
          const rotated = [...ids.slice(k), ...ids.slice(0, k)];
          expect(canonicalKey(rotated)).toBe(canonicalKey(ids));
        },
      ),
    );
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm test src/analysis`
Expected: FAIL — cannot resolve `./canonical`, `./loops`.

- [ ] **Step 3: Implement**

`src/analysis/canonical.ts`:

```ts
import { idNumber } from "@/model/ids";

/** Loop key: the variable ids rotated to start at the lowest numeric id, joined with ">". */
export function canonicalKey(variables: readonly string[]): string {
  if (variables.length === 0) throw new Error("A loop needs at least one variable");
  let start = 0;
  variables.forEach((id, i) => {
    if (idNumber(id) < idNumber(variables[start]!)) start = i;
  });
  return [...variables.slice(start), ...variables.slice(0, start)].join(">");
}
```

`src/analysis/loops.ts`:

```ts
import { CAPS } from "@/model/caps";
import { compareIds, idNumber } from "@/model/ids";
import type { Diagram, Link, Polarity } from "@/model/schema";

export type LoopType = "R" | "B";

export interface Loop {
  key: string;
  variables: string[];
  links: string[];
  type: LoopType;
}

export interface LoopAnalysis {
  loops: Loop[];
  /** False when a cap stopped the search; more loops may exist. */
  complete: boolean;
}

export interface LoopLimits {
  maxLoops: number;
  maxSteps: number;
}

const DEFAULT_LIMITS: LoopLimits = {
  maxLoops: CAPS.maxLoops,
  maxSteps: CAPS.maxLoopSearchSteps,
};

export function loopType(polarities: readonly Polarity[]): LoopType {
  return polarities.filter((p) => p === "-").length % 2 === 1 ? "B" : "R";
}

/**
 * Deterministic loop enumeration. For each start variable (in numeric id order) a
 * depth-first search follows outgoing links (in numeric id order) through variables
 * with a higher id only, so every loop is found exactly once, starting at its lowest
 * id — which is already its canonical key. Stops at the loop or step cap.
 */
export function findLoops(d: Diagram, limits: LoopLimits = DEFAULT_LIMITS): LoopAnalysis {
  const varIds = Object.keys(d.variables).sort(compareIds);
  const outgoing = new Map<string, Link[]>(varIds.map((id) => [id, []]));
  for (const link of Object.values(d.links).sort((a, b) => compareIds(a.id, b.id))) {
    outgoing.get(link.from)?.push(link);
  }

  const loops: Loop[] = [];
  let steps = 0;
  let stopped = false;

  for (const start of varIds) {
    const startNumber = idNumber(start);
    const pathVars = [start];
    const pathLinks: Link[] = [];
    const onPath = new Set([start]);

    const visit = (node: string): void => {
      for (const link of outgoing.get(node) ?? []) {
        if (stopped) return;
        steps += 1;
        if (steps > limits.maxSteps) {
          stopped = true;
          return;
        }
        if (link.to === start) {
          const links = [...pathLinks, link];
          loops.push({
            key: pathVars.join(">"),
            variables: [...pathVars],
            links: links.map((l) => l.id),
            type: loopType(links.map((l) => l.polarity)),
          });
          if (loops.length >= limits.maxLoops) {
            stopped = true;
            return;
          }
          continue;
        }
        if (idNumber(link.to) < startNumber || onPath.has(link.to)) continue;
        pathVars.push(link.to);
        pathLinks.push(link);
        onPath.add(link.to);
        visit(link.to);
        pathVars.pop();
        pathLinks.pop();
        onPath.delete(link.to);
      }
    };

    visit(start);
    if (stopped) break;
  }

  return { loops, complete: !stopped };
}
```

Note: reaching exactly `maxLoops` loops marks the analysis incomplete even if no more exist. This is intentional (conservative) and matches the spec's "partially analysed" notice.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test src/analysis`
Expected: PASS (including both property tests, 100 runs each by default).

- [ ] **Step 5: Full check and commit**

```bash
pnpm typecheck && pnpm lint && pnpm test
git add src/analysis
git commit -m "feat(analysis): add deterministic, capped loop enumeration with canonical keys

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Stable loop numbering and labels

**Files:**

- Create: `src/analysis/numbering.ts`
- Test: `src/analysis/numbering.test.ts`

**Interfaces:**

- Consumes: `findLoops`, `Loop`, `LoopAnalysis` (Task 5); `Diagram` (Task 3); `CAPS` (Task 2).
- Produces:
  - `interface LabelledLoop extends Loop { label: string; name?: string }`
  - `numberLoops(d: Diagram, analysis: LoopAnalysis, maxEntries?: number): Diagram` — returns a new diagram with numbers assigned (per type, never reused) and orphaned entries pruned beyond the cap
  - `labelLoops(d: Diagram, analysis: LoopAnalysis): LabelledLoop[]` — call after `numberLoops`

- [ ] **Step 1: Write the failing tests**

`src/analysis/numbering.test.ts`:

```ts
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Diagram } from "@/model/schema";
import { makeDiagram } from "@/test/fixtures";
import { findLoops } from "./loops";
import { labelLoops, numberLoops } from "./numbering";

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

const renumber = (d: Diagram) => numberLoops(d, findLoops(d));
const labels = (d: Diagram) => labelLoops(d, findLoops(d)).map((l) => `${l.key}=${l.label}`);

describe("numberLoops", () => {
  it("numbers R and B loops in separate series", () => {
    const d = renumber(population());
    expect(labels(d)).toEqual(["v1>v2=R1", "v1>v3=B1"]);
    expect(d.counters).toMatchObject({ nextR: 2, nextB: 2 });
  });

  it("is idempotent", () => {
    const once = renumber(population());
    expect(renumber(once)).toEqual(once);
  });

  it("gives a retyped loop a new number and restores the old one when flipped back", () => {
    let d = renumber(population());
    d = { ...d, links: { ...d.links, l4: { ...d.links.l4!, polarity: "+" } } };
    d = renumber(d);
    expect(labels(d)).toEqual(["v1>v2=R1", "v1>v3=R2"]);
    d = { ...d, links: { ...d.links, l4: { ...d.links.l4!, polarity: "-" } } };
    d = renumber(d);
    expect(labels(d)).toEqual(["v1>v2=R1", "v1>v3=B1"]);
    expect(d.counters).toMatchObject({ nextR: 3, nextB: 2 });
  });

  it("keeps the number and name of a loop that disappears and comes back", () => {
    let d = renumber(population());
    d = { ...d, loops: { ...d.loops, "v1>v3": { ...d.loops["v1>v3"]!, name: "Mortality" } } };
    const { l4, ...withoutL4 } = d.links;
    const broken = renumber({ ...d, links: withoutL4 });
    expect(broken.loops["v1>v3"]).toEqual({ numbers: { B: 1 }, name: "Mortality" });
    const restored = renumber({ ...broken, links: { ...broken.links, l4: l4! } });
    expect(labelLoops(restored, findLoops(restored))[1]).toMatchObject({
      label: "B1",
      name: "Mortality",
    });
  });

  it("prunes the oldest orphaned entries beyond the cap, never current loops", () => {
    const d = population();
    d.loops = {
      "v8>v9": { numbers: { R: 7 } },
      "v7>v9": { numbers: { R: 8 } },
      "v6>v9": { numbers: { R: 9 } },
    };
    const result = numberLoops(d, findLoops(d), 4);
    // 5 entries, cap 4: only the oldest orphan ("v8>v9") is removed.
    expect(Object.keys(result.loops)).toEqual(["v7>v9", "v6>v9", "v1>v2", "v1>v3"]);
  });
});

describe("numberLoops properties", () => {
  it("never reuses a number within a type across any sequence of sign flips", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 6 }), { maxLength: 30 }), (flips) => {
        let d = renumber(
          makeDiagram(
            ["A", "B", "C"],
            [
              ["A", "B", "+"],
              ["B", "A", "+"],
              ["B", "C", "+"],
              ["C", "B", "-"],
              ["A", "C", "+"],
              ["C", "A", "+"],
            ],
          ),
        );
        for (const n of flips) {
          const id = `l${n}`;
          const link = d.links[id]!;
          d = renumber({
            ...d,
            links: { ...d.links, [id]: { ...link, polarity: link.polarity === "+" ? "-" : "+" } },
          });
        }
        for (const type of ["R", "B"] as const) {
          const used = Object.values(d.loops)
            .map((e) => e.numbers[type])
            .filter((n): n is number => n !== undefined);
          expect(new Set(used).size).toBe(used.length);
        }
      }),
    );
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm test src/analysis/numbering.test.ts`
Expected: FAIL — cannot resolve `./numbering`.

- [ ] **Step 3: Implement**

`src/analysis/numbering.ts`:

```ts
import { CAPS } from "@/model/caps";
import type { Diagram } from "@/model/schema";
import type { Loop, LoopAnalysis } from "./loops";

export interface LabelledLoop extends Loop {
  /** e.g. "R2"; empty only if numberLoops has not been run. */
  label: string;
  name?: string;
}

/**
 * Assigns each enumerated loop a number for its current type if it has none yet.
 * Numbers come from the per-type counters and are never reused. Entries of loops
 * that no longer exist are kept (so a re-formed loop regains its numbers and name)
 * until the entry cap is exceeded; then the oldest orphaned entries are removed.
 */
export function numberLoops(
  d: Diagram,
  analysis: LoopAnalysis,
  maxEntries: number = CAPS.loopEntries,
): Diagram {
  const loops = { ...d.loops };
  const counters = { ...d.counters };
  const current = new Set<string>();

  for (const loop of analysis.loops) {
    current.add(loop.key);
    const entry = loops[loop.key] ?? { numbers: {} };
    if (entry.numbers[loop.type] === undefined) {
      const counter = loop.type === "R" ? "nextR" : "nextB";
      loops[loop.key] = { ...entry, numbers: { ...entry.numbers, [loop.type]: counters[counter] } };
      counters[counter] += 1;
    }
  }

  let excess = Object.keys(loops).length - maxEntries;
  for (const key of Object.keys(loops)) {
    if (excess <= 0) break;
    if (!current.has(key)) {
      delete loops[key];
      excess -= 1;
    }
  }

  return { ...d, loops, counters };
}

export function labelLoops(d: Diagram, analysis: LoopAnalysis): LabelledLoop[] {
  return analysis.loops.map((loop) => {
    const entry = d.loops[loop.key];
    const number = entry?.numbers[loop.type];
    return {
      ...loop,
      label: number === undefined ? "" : `${loop.type}${number}`,
      ...(entry?.name ? { name: entry.name } : {}),
    };
  });
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test src/analysis`
Expected: PASS.

- [ ] **Step 5: Full check and commit**

```bash
pnpm typecheck && pnpm lint && pnpm test
git add src/analysis
git commit -m "feat(analysis): add stable per-type loop numbering and labels

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Command schema, change summary and applyBatch for variables, links, context and title

**Files:**

- Create: `src/commands/schema.ts`, `src/commands/summary.ts`, `src/commands/apply.ts`
- Test: `src/commands/apply.test.ts`

**Interfaces:**

- Consumes: everything from Tasks 2–6.
- Produces:
  - `commandSchema` (zod discriminated union on `op`); `type Command`
  - `interface RecordDiff { added: string[]; updated: string[]; removed: string[] }`
  - `interface LoopDiff { created: LabelledLoop[]; broken: LabelledLoop[]; retyped: { before: LabelledLoop; after: LabelledLoop }[] }`
  - `interface ChangeSummary { variables: RecordDiff; links: RecordDiff; loops: LoopDiff; contextChanged: boolean; titleChanged: boolean }`
  - `summarize(original: Diagram, final: Diagram, before: LabelledLoop[], after: LabelledLoop[]): ChangeSummary`
  - `type Source = "ai" | "user"`; `interface Rejection { index: number; reason: string }`
  - `interface ApplyOptions { source: Source; now: string }`
  - `interface ApplyResult { diagram: Diagram; summary: ChangeSummary; rejected: Rejection[]; changed: boolean; analysis: LoopAnalysis }`
  - `applyBatch(original: Diagram, commands: readonly unknown[], options: ApplyOptions): ApplyResult`
  - Note for Plan 2: new variables get `position: { col: 0, row: 0 }`; the store must place `summary.variables.added` with the layout module before committing.

This task implements every command except `nameLoop` with a variable list (Task 8 adds that and the loop-specific tests). `nameLoop` with a label is included here because it is a one-liner.

- [ ] **Step 1: Write the failing tests**

`src/commands/apply.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { createEmptyDiagram } from "@/model/diagram";
import type { Diagram } from "@/model/schema";
import { FIXED_ID, T0, T1 } from "@/test/fixtures";
import { applyBatch, type Source } from "./apply";

const empty = () => createEmptyDiagram({ id: FIXED_ID, now: T0 });
const run = (d: Diagram, commands: unknown[], source: Source = "ai") =>
  applyBatch(d, commands, { source, now: T1 });

/** Diagram with variables A (v1), B (v2), C (v3) and link A->B (l1). */
function abc(): Diagram {
  const result = run(empty(), [
    { op: "addVariable", tempId: "t1", name: "A" },
    { op: "addVariable", tempId: "t2", name: "B" },
    { op: "addVariable", tempId: "t3", name: "C" },
    { op: "addLink", from: "t1", to: "t2", polarity: "+" },
  ]);
  expect(result.rejected).toEqual([]);
  return result.diagram;
}

describe("applyBatch — variables", () => {
  it("adds variables with sequential ids and normalised names", () => {
    const { diagram, summary, changed } = run(empty(), [
      { op: "addVariable", tempId: "t1", name: "  Wait   time " },
      { op: "addVariable", tempId: "t2", name: "Support tickets", description: "Open tickets" },
    ]);
    expect(changed).toBe(true);
    expect(diagram.variables.v1).toEqual({
      id: "v1",
      name: "Wait time",
      position: { col: 0, row: 0 },
    });
    expect(diagram.variables.v2?.description).toBe("Open tickets");
    expect(diagram.counters.nextVariable).toBe(3);
    expect(diagram.updatedAt).toBe(T1);
    expect(summary.variables.added).toEqual(["v1", "v2"]);
  });

  it("rejects duplicate names, pointing to the existing variable", () => {
    const { rejected } = run(abc(), [{ op: "addVariable", tempId: "t1", name: " b " }]);
    expect(rejected).toEqual([{ index: 0, reason: "name exists as v2" }]);
  });

  it("requires a tempId from the AI but not from the user", () => {
    expect(run(empty(), [{ op: "addVariable", name: "A" }], "ai").rejected[0]?.reason).toBe(
      "tempId is required",
    );
    expect(run(empty(), [{ op: "addVariable", name: "A" }], "user").rejected).toEqual([]);
  });

  it("rejects a duplicate tempId without invalidating the first one", () => {
    const { diagram, rejected } = run(empty(), [
      { op: "addVariable", tempId: "t1", name: "A" },
      { op: "addVariable", tempId: "t1", name: "B" },
      { op: "addVariable", tempId: "t2", name: "C" },
      { op: "addLink", from: "t1", to: "t2", polarity: "+" },
    ]);
    expect(rejected).toEqual([{ index: 1, reason: "duplicate tempId t1" }]);
    expect(Object.values(diagram.links)).toHaveLength(1);
  });

  it("rejects commands that depend on a rejected addVariable", () => {
    const { rejected } = run(abc(), [
      { op: "addVariable", tempId: "t1", name: "A" },
      { op: "addLink", from: "t1", to: "v2", polarity: "+" },
    ]);
    expect(rejected).toEqual([
      { index: 0, reason: "name exists as v1" },
      { index: 1, reason: "depends on rejected command (t1)" },
    ]);
  });

  it("renames and edits descriptions; an empty description removes it", () => {
    const start = run(abc(), [{ op: "updateVariable", variable: "v1", description: "x" }]).diagram;
    const { diagram, summary } = run(start, [
      { op: "updateVariable", variable: "v1", name: "Alpha", description: "" },
    ]);
    expect(diagram.variables.v1).toEqual({ id: "v1", name: "Alpha", position: { col: 0, row: 0 } });
    expect(summary.variables.updated).toEqual(["v1"]);
  });

  it("allows changing only the capitalisation of a variable's own name", () => {
    expect(run(abc(), [{ op: "updateVariable", variable: "v1", name: "a" }]).rejected).toEqual([]);
  });

  it("removes a variable together with its links", () => {
    const { diagram, summary } = run(abc(), [{ op: "removeVariable", variable: "v2" }]);
    expect(diagram.variables.v2).toBeUndefined();
    expect(diagram.links.l1).toBeUndefined();
    expect(summary.variables.removed).toEqual(["v2"]);
    expect(summary.links.removed).toEqual(["l1"]);
  });

  it("rejects commands on a variable removed earlier in the same batch", () => {
    const { rejected } = run(empty(), [
      { op: "addVariable", tempId: "t1", name: "A" },
      { op: "removeVariable", variable: "t1" },
      { op: "updateVariable", variable: "t1", name: "B" },
    ]);
    expect(rejected).toEqual([{ index: 2, reason: "unknown variable v1" }]);
  });

  it("never reuses ids", () => {
    let d = run(abc(), [{ op: "removeVariable", variable: "v3" }]).diagram;
    d = run(d, [{ op: "addVariable", tempId: "t1", name: "D" }]).diagram;
    expect(Object.keys(d.variables)).toEqual(["v1", "v2", "v4"]);
  });

  it("enforces the 60-variable cap", () => {
    const commands = Array.from({ length: 61 }, (_, i) => ({
      op: "addVariable",
      tempId: `t${i + 1}`,
      name: `Var ${i + 1}`,
    }));
    const { diagram, rejected } = run(empty(), commands);
    expect(Object.keys(diagram.variables)).toHaveLength(60);
    expect(rejected).toEqual([{ index: 60, reason: "variable limit (60) reached" }]);
  });
});

describe("applyBatch — links", () => {
  it("adds links between existing variables", () => {
    const { diagram } = run(abc(), [
      { op: "addLink", from: "v2", to: "v3", polarity: "-", delay: true, explanation: "Why" },
    ]);
    expect(diagram.links.l2).toEqual({
      id: "l2",
      from: "v2",
      to: "v3",
      polarity: "-",
      delay: true,
      explanation: "Why",
    });
  });

  it("rejects self-links, duplicates and unknown variables but allows the reverse direction", () => {
    const { rejected, diagram } = run(abc(), [
      { op: "addLink", from: "v1", to: "v1", polarity: "+" },
      { op: "addLink", from: "v1", to: "v2", polarity: "-" },
      { op: "addLink", from: "v1", to: "v9", polarity: "+" },
      { op: "addLink", from: "v2", to: "v1", polarity: "+" },
    ]);
    expect(rejected).toEqual([
      { index: 0, reason: "a variable cannot link to itself" },
      { index: 1, reason: "link exists as l1" },
      { index: 2, reason: "unknown variable v9" },
    ]);
    expect(diagram.links.l2).toMatchObject({ from: "v2", to: "v1" });
  });

  it("updates and removes links", () => {
    let d = run(abc(), [
      { op: "updateLink", link: "l1", polarity: "-", delay: true, explanation: "x" },
    ]).diagram;
    expect(d.links.l1).toMatchObject({ polarity: "-", delay: true, explanation: "x" });
    d = run(d, [{ op: "updateLink", link: "l1", explanation: "" }]).diagram;
    expect(d.links.l1?.explanation).toBeUndefined();
    const result = run(d, [
      { op: "removeLink", link: "l1" },
      { op: "removeLink", link: "l1" },
    ]);
    expect(result.diagram.links.l1).toBeUndefined();
    expect(result.rejected).toEqual([{ index: 1, reason: "unknown link l1" }]);
  });
});

describe("applyBatch — context, title and user-only commands", () => {
  it("sets the context", () => {
    const { diagram, summary } = run(abc(), [{ op: "setContext", text: "Overloaded support" }]);
    expect(diagram.context).toBe("Overloaded support");
    expect(summary.contextChanged).toBe(true);
  });

  it("lets the AI set the title only until the user has set it", () => {
    let d = run(abc(), [{ op: "setTitle", title: "Support" }]).diagram;
    expect(d.title).toBe("Support");
    expect(d.titleSetByUser).toBe(false);
    d = run(d, [{ op: "setTitle", title: "Mine" }], "user").diagram;
    expect(d.titleSetByUser).toBe(true);
    const result = run(d, [{ op: "setTitle", title: "AI title" }]);
    expect(result.rejected[0]?.reason).toBe("the title was set by the user");
    expect(result.diagram.title).toBe("Mine");
  });

  it("refuses moveVariable and setLinkBend from the AI but accepts them from the user", () => {
    const commands = [
      { op: "moveVariable", variable: "v1", position: { col: 4, row: 2 } },
      { op: "setLinkBend", link: "l1", bend: -0.3 },
    ];
    expect(run(abc(), commands, "ai").rejected.map((r) => r.reason)).toEqual([
      "moveVariable is not available to the AI",
      "setLinkBend is not available to the AI",
    ]);
    const { diagram } = run(abc(), commands, "user");
    expect(diagram.variables.v1?.position).toEqual({ col: 4, row: 2 });
    expect(diagram.links.l1?.bend).toBe(-0.3);
  });
});

describe("applyBatch — batch semantics", () => {
  it("applies the valid subset of an AI batch", () => {
    const { diagram, rejected } = run(abc(), [
      { op: "addLink", from: "v2", to: "v3", polarity: "+" },
      { op: "removeLink", link: "l99" },
    ]);
    expect(diagram.links.l2).toBeDefined();
    expect(rejected).toHaveLength(1);
  });

  it("applies a user batch all-or-nothing", () => {
    const start = abc();
    const result = run(
      start,
      [
        { op: "addLink", from: "v2", to: "v3", polarity: "+" },
        { op: "removeLink", link: "l99" },
      ],
      "user",
    );
    expect(result.diagram).toBe(start);
    expect(result.changed).toBe(false);
    expect(result.rejected).toEqual([{ index: 1, reason: "unknown link l99" }]);
  });

  it("rejects malformed commands with a readable reason", () => {
    const { rejected } = run(abc(), [{ op: "addLink", from: "v1" }, { op: "explode" }]);
    expect(rejected).toHaveLength(2);
    expect(rejected[0]?.reason).toContain("to");
  });

  it("returns the original diagram unchanged when nothing changes", () => {
    const start = abc();
    const result = run(start, [{ op: "setContext", text: "" }]);
    expect(result.changed).toBe(false);
    expect(result.diagram).toBe(start);
  });

  it("does not mutate the input diagram", () => {
    const start = abc();
    const snapshot = structuredClone(start);
    run(start, [{ op: "removeVariable", variable: "v1" }]);
    expect(start).toEqual(snapshot);
  });

  it("names an existing loop by its label and rejects unknown labels", () => {
    const start = run(abc(), [{ op: "addLink", from: "v2", to: "v1", polarity: "+" }]).diagram;
    const { diagram, rejected } = run(start, [
      { op: "nameLoop", loop: "R1", name: "Momentum" },
      { op: "nameLoop", loop: "B7", name: "Nope" },
    ]);
    expect(diagram.loops["v1>v2"]?.name).toBe("Momentum");
    expect(rejected).toEqual([{ index: 1, reason: "unknown loop B7" }]);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm test src/commands`
Expected: FAIL — cannot resolve `./apply`.

- [ ] **Step 3: Implement the command schema**

`src/commands/schema.ts`:

```ts
import { z } from "zod";
import { CAPS } from "@/model/caps";
import { LOOP_LABEL, TEMP_ID } from "@/model/ids";
import { polaritySchema, positionSchema } from "@/model/schema";

const ref = z.string().min(1);
const name = z.string().max(CAPS.nameLength);
const description = z.string().max(CAPS.descriptionLength);
const explanation = z.string().max(CAPS.explanationLength);

/** Domain edit commands, shared by manual edits, AI batches and the AI tool contract. */
export const commandSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("addVariable"),
    tempId: z.string().regex(TEMP_ID).optional(),
    name,
    description: description.optional(),
  }),
  z.object({
    op: z.literal("updateVariable"),
    variable: ref,
    name: name.optional(),
    description: description.optional(),
  }),
  z.object({ op: z.literal("removeVariable"), variable: ref }),
  z.object({
    op: z.literal("addLink"),
    from: ref,
    to: ref,
    polarity: polaritySchema,
    delay: z.boolean().optional(),
    explanation: explanation.optional(),
  }),
  z.object({
    op: z.literal("updateLink"),
    link: ref,
    polarity: polaritySchema.optional(),
    delay: z.boolean().optional(),
    explanation: explanation.optional(),
  }),
  z.object({ op: z.literal("removeLink"), link: ref }),
  z.object({
    op: z.literal("nameLoop"),
    loop: z.union([z.string().regex(LOOP_LABEL), z.array(ref).min(2)]),
    name: z.string().min(1).max(CAPS.loopNameLength),
  }),
  z.object({ op: z.literal("setContext"), text: z.string().max(CAPS.contextLength) }),
  z.object({ op: z.literal("setTitle"), title: z.string().min(1).max(CAPS.titleLength) }),
  z.object({ op: z.literal("moveVariable"), variable: ref, position: positionSchema }),
  z.object({ op: z.literal("setLinkBend"), link: ref, bend: z.number().min(-1).max(1) }),
]);

export type Command = z.infer<typeof commandSchema>;
```

- [ ] **Step 4: Implement the change summary**

`src/commands/summary.ts`:

```ts
import type { LabelledLoop } from "@/analysis/numbering";
import { compareIds } from "@/model/ids";
import type { Diagram } from "@/model/schema";
import { stableEqual } from "@/model/stable";

export interface RecordDiff {
  added: string[];
  updated: string[];
  removed: string[];
}

export interface LoopDiff {
  created: LabelledLoop[];
  broken: LabelledLoop[];
  retyped: { before: LabelledLoop; after: LabelledLoop }[];
}

export interface ChangeSummary {
  variables: RecordDiff;
  links: RecordDiff;
  loops: LoopDiff;
  contextChanged: boolean;
  titleChanged: boolean;
}

export function diffRecords(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): RecordDiff {
  return {
    added: Object.keys(after)
      .filter((k) => !(k in before))
      .sort(compareIds),
    updated: Object.keys(after)
      .filter((k) => k in before && !stableEqual(before[k], after[k]))
      .sort(compareIds),
    removed: Object.keys(before)
      .filter((k) => !(k in after))
      .sort(compareIds),
  };
}

export function diffLoops(
  before: readonly LabelledLoop[],
  after: readonly LabelledLoop[],
): LoopDiff {
  const beforeByKey = new Map(before.map((l) => [l.key, l]));
  const afterByKey = new Map(after.map((l) => [l.key, l]));
  return {
    created: after.filter((l) => !beforeByKey.has(l.key)),
    broken: before.filter((l) => !afterByKey.has(l.key)),
    retyped: after.flatMap((l) => {
      const previous = beforeByKey.get(l.key);
      return previous && previous.type !== l.type ? [{ before: previous, after: l }] : [];
    }),
  };
}

export function summarize(
  original: Diagram,
  final: Diagram,
  before: readonly LabelledLoop[],
  after: readonly LabelledLoop[],
): ChangeSummary {
  return {
    variables: diffRecords(original.variables, final.variables),
    links: diffRecords(original.links, final.links),
    loops: diffLoops(before, after),
    contextChanged: original.context !== final.context,
    titleChanged: original.title !== final.title,
  };
}
```

- [ ] **Step 5: Implement applyBatch**

`src/commands/apply.ts`:

```ts
import { findLoops, type LoopAnalysis } from "@/analysis/loops";
import { labelLoops, numberLoops } from "@/analysis/numbering";
import { CAPS } from "@/model/caps";
import { TEMP_ID } from "@/model/ids";
import { nameKey, normalizeName } from "@/model/names";
import { formatIssues } from "@/model/result";
import type { Diagram } from "@/model/schema";
import { stableEqual } from "@/model/stable";
import { commandSchema, type Command } from "./schema";
import { summarize, type ChangeSummary } from "./summary";

export type Source = "ai" | "user";

export interface Rejection {
  index: number;
  reason: string;
}

export interface ApplyOptions {
  source: Source;
  now: string;
}

export interface ApplyResult {
  diagram: Diagram;
  summary: ChangeSummary;
  rejected: Rejection[];
  changed: boolean;
  analysis: LoopAnalysis;
}

const AI_FORBIDDEN: ReadonlySet<Command["op"]> = new Set<Command["op"]>([
  "moveVariable",
  "setLinkBend",
]);

type Resolved = { id: string } | { error: string };

/**
 * Validates and applies a batch of edit commands in order, each against the state
 * left by the previous ones. AI batches apply their valid subset; user batches are
 * all-or-nothing. Loops are re-analysed and numbered once at the end. The input
 * diagram is never mutated. New variables get position {col: 0, row: 0}; the caller
 * must place them (layout) before committing.
 */
export function applyBatch(
  original: Diagram,
  commands: readonly unknown[],
  options: ApplyOptions,
): ApplyResult {
  const originalAnalysis = findLoops(original);
  const beforeLoops = labelLoops(original, originalAnalysis);
  const labelToKey = new Map(beforeLoops.map((l) => [l.label, l.key]));

  const draft: Diagram = structuredClone(original);
  const temps = new Map<string, string>();
  const rejectedTemps = new Set<string>();
  const rejected: Rejection[] = [];
  const deferredLoopNames: { index: number; refs: string[]; name: string }[] = [];

  /** Resolves a variable id or temp id to a variable that exists in the draft right now. */
  const resolveVariable = (ref: string): Resolved => {
    let id = ref;
    if (TEMP_ID.test(ref)) {
      if (rejectedTemps.has(ref)) return { error: `depends on rejected command (${ref})` };
      const mapped = temps.get(ref);
      if (!mapped) return { error: `unknown temp id ${ref}` };
      id = mapped;
    }
    return draft.variables[id] ? { id } : { error: `unknown variable ${id}` };
  };

  const variableNamed = (name: string, exceptId?: string): string | undefined =>
    Object.values(draft.variables).find(
      (v) => v.id !== exceptId && nameKey(v.name) === nameKey(name),
    )?.id;

  const applyOne = (cmd: Command, index: number): string | null => {
    if (options.source === "ai" && AI_FORBIDDEN.has(cmd.op)) {
      return `${cmd.op} is not available to the AI`;
    }
    switch (cmd.op) {
      case "addVariable": {
        if (cmd.tempId !== undefined && (temps.has(cmd.tempId) || rejectedTemps.has(cmd.tempId))) {
          return `duplicate tempId ${cmd.tempId}`;
        }
        if (options.source === "ai" && cmd.tempId === undefined) return "tempId is required";
        if (Object.keys(draft.variables).length >= CAPS.variables) {
          return `variable limit (${CAPS.variables}) reached`;
        }
        const name = normalizeName(cmd.name);
        if (!name) return "name is empty";
        const existing = variableNamed(name);
        if (existing) return `name exists as ${existing}`;
        const id = `v${draft.counters.nextVariable}`;
        draft.counters.nextVariable += 1;
        draft.variables[id] = {
          id,
          name,
          ...(cmd.description ? { description: cmd.description } : {}),
          position: { col: 0, row: 0 },
        };
        if (cmd.tempId !== undefined) temps.set(cmd.tempId, id);
        return null;
      }
      case "updateVariable": {
        const resolved = resolveVariable(cmd.variable);
        if ("error" in resolved) return resolved.error;
        const variable = draft.variables[resolved.id]!;
        if (cmd.name !== undefined) {
          const name = normalizeName(cmd.name);
          if (!name) return "name is empty";
          const existing = variableNamed(name, variable.id);
          if (existing) return `name exists as ${existing}`;
          variable.name = name;
        }
        if (cmd.description !== undefined) {
          if (cmd.description === "") delete variable.description;
          else variable.description = cmd.description;
        }
        return null;
      }
      case "removeVariable": {
        const resolved = resolveVariable(cmd.variable);
        if ("error" in resolved) return resolved.error;
        delete draft.variables[resolved.id];
        for (const link of Object.values(draft.links)) {
          if (link.from === resolved.id || link.to === resolved.id) delete draft.links[link.id];
        }
        return null;
      }
      case "addLink": {
        const from = resolveVariable(cmd.from);
        if ("error" in from) return from.error;
        const to = resolveVariable(cmd.to);
        if ("error" in to) return to.error;
        if (from.id === to.id) return "a variable cannot link to itself";
        const existing = Object.values(draft.links).find(
          (l) => l.from === from.id && l.to === to.id,
        );
        if (existing) return `link exists as ${existing.id}`;
        if (Object.keys(draft.links).length >= CAPS.links) {
          return `link limit (${CAPS.links}) reached`;
        }
        const id = `l${draft.counters.nextLink}`;
        draft.counters.nextLink += 1;
        draft.links[id] = {
          id,
          from: from.id,
          to: to.id,
          polarity: cmd.polarity,
          delay: cmd.delay ?? false,
          ...(cmd.explanation ? { explanation: cmd.explanation } : {}),
        };
        return null;
      }
      case "updateLink": {
        const link = draft.links[cmd.link];
        if (!link) return `unknown link ${cmd.link}`;
        if (cmd.polarity !== undefined) link.polarity = cmd.polarity;
        if (cmd.delay !== undefined) link.delay = cmd.delay;
        if (cmd.explanation !== undefined) {
          if (cmd.explanation === "") delete link.explanation;
          else link.explanation = cmd.explanation;
        }
        return null;
      }
      case "removeLink": {
        if (!draft.links[cmd.link]) return `unknown link ${cmd.link}`;
        delete draft.links[cmd.link];
        return null;
      }
      case "nameLoop": {
        const name = normalizeName(cmd.name);
        if (!name) return "loop name is empty";
        if (typeof cmd.loop === "string") {
          const key = labelToKey.get(cmd.loop);
          if (!key) return `unknown loop ${cmd.loop}`;
          draft.loops[key] = { ...(draft.loops[key] ?? { numbers: {} }), name };
          return null;
        }
        deferredLoopNames.push({ index, refs: cmd.loop, name });
        return null;
      }
      case "setContext": {
        draft.context = cmd.text;
        return null;
      }
      case "setTitle": {
        if (options.source === "ai" && draft.titleSetByUser) return "the title was set by the user";
        const title = normalizeName(cmd.title);
        if (!title) return "title is empty";
        draft.title = title;
        if (options.source === "user") draft.titleSetByUser = true;
        return null;
      }
      case "moveVariable": {
        const resolved = resolveVariable(cmd.variable);
        if ("error" in resolved) return resolved.error;
        draft.variables[resolved.id]!.position = { ...cmd.position };
        return null;
      }
      case "setLinkBend": {
        const link = draft.links[cmd.link];
        if (!link) return `unknown link ${cmd.link}`;
        link.bend = cmd.bend;
        return null;
      }
    }
  };

  commands.forEach((raw, index) => {
    const parsed = commandSchema.safeParse(raw);
    if (!parsed.success) {
      rejected.push({ index, reason: formatIssues(parsed.error) });
      const tempId = (raw as { op?: unknown; tempId?: unknown } | null)?.tempId;
      if (typeof tempId === "string" && TEMP_ID.test(tempId) && !temps.has(tempId)) {
        rejectedTemps.add(tempId);
      }
      return;
    }
    const cmd = parsed.data;
    const reason = applyOne(cmd, index);
    if (reason === null) return;
    rejected.push({ index, reason });
    if (cmd.op === "addVariable" && cmd.tempId !== undefined && !temps.has(cmd.tempId)) {
      rejectedTemps.add(cmd.tempId);
    }
  });

  applyDeferredLoopNames(draft, deferredLoopNames, resolveVariable, rejected);
  rejected.sort((a, b) => a.index - b.index);

  if (options.source === "user" && rejected.length > 0) {
    return {
      diagram: original,
      summary: summarize(original, original, beforeLoops, beforeLoops),
      rejected,
      changed: false,
      analysis: originalAnalysis,
    };
  }

  const analysis = findLoops(draft);
  const numbered = numberLoops(draft, analysis);
  const changed = !stableEqual(original, numbered);
  const diagram = changed ? { ...numbered, updatedAt: options.now } : original;
  const afterLoops = labelLoops(diagram, analysis);
  return {
    diagram,
    summary: summarize(original, diagram, beforeLoops, afterLoops),
    rejected,
    changed,
    analysis,
  };
}

/** Task 8 fills this in; for now variable-list names are rejected. */
function applyDeferredLoopNames(
  _draft: Diagram,
  deferred: { index: number; refs: string[]; name: string }[],
  _resolveVariable: (ref: string) => Resolved,
  rejected: Rejection[],
): void {
  for (const item of deferred) {
    rejected.push({
      index: item.index,
      reason: "naming a loop by its variables is not supported yet",
    });
  }
}
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `pnpm test src/commands`
Expected: PASS (all tests in `apply.test.ts`).

- [ ] **Step 7: Full check and commit**

```bash
pnpm typecheck && pnpm lint && pnpm test
git add src/commands
git commit -m "feat(commands): add command schema, change summary and applyBatch

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Loop-aware commands — naming by variables, created/broken/retyped summaries

**Files:**

- Modify: `src/commands/apply.ts` (replace `applyDeferredLoopNames`)
- Test: `src/commands/loops.test.ts`

**Interfaces:**

- Consumes: `applyBatch` and its internals (Task 7), `canonicalKey` (Task 5).
- Produces: `nameLoop { loop: VarId[] | TempId[] }` support; loop entries in `ChangeSummary.loops` verified end to end.

- [ ] **Step 1: Write the failing tests**

`src/commands/loops.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { createEmptyDiagram } from "@/model/diagram";
import type { Diagram } from "@/model/schema";
import { FIXED_ID, T0, T1 } from "@/test/fixtures";
import { applyBatch } from "./apply";

const run = (d: Diagram, commands: unknown[]) => applyBatch(d, commands, { source: "ai", now: T1 });
const empty = () => createEmptyDiagram({ id: FIXED_ID, now: T0 });

const firstDraft = [
  { op: "addVariable", tempId: "t1", name: "Customers" },
  { op: "addVariable", tempId: "t2", name: "Word of mouth" },
  { op: "addLink", from: "t1", to: "t2", polarity: "+" },
  { op: "addLink", from: "t2", to: "t1", polarity: "+" },
  { op: "nameLoop", loop: ["t2", "t1"], name: "Word of mouth spiral" },
];

describe("loops through commands", () => {
  it("creates, numbers and names a loop in one batch using temp ids", () => {
    const { diagram, summary, rejected } = run(empty(), firstDraft);
    expect(rejected).toEqual([]);
    expect(diagram.loops["v1>v2"]).toEqual({ numbers: { R: 1 }, name: "Word of mouth spiral" });
    expect(summary.loops.created).toMatchObject([
      { key: "v1>v2", label: "R1", name: "Word of mouth spiral", type: "R" },
    ]);
  });

  it("rejects a variable list that is not a loop", () => {
    const start = run(empty(), firstDraft.slice(0, 3)).diagram; // only v1 -> v2
    const { rejected } = run(start, [{ op: "nameLoop", loop: ["v1", "v2"], name: "X" }]);
    expect(rejected).toEqual([{ index: 0, reason: "no link from v2 to v1" }]);
  });

  it("rejects a variable list naming the same variable twice", () => {
    const start = run(empty(), firstDraft).diagram;
    const { rejected } = run(start, [{ op: "nameLoop", loop: ["v1", "v2", "v1"], name: "X" }]);
    expect(rejected).toEqual([{ index: 0, reason: "loop lists a variable twice" }]);
  });

  it("reports retyped loops with before and after labels", () => {
    const start = run(empty(), firstDraft).diagram;
    const { summary } = run(start, [{ op: "updateLink", link: "l2", polarity: "-" }]);
    expect(summary.loops.retyped).toHaveLength(1);
    expect(summary.loops.retyped[0]?.before.label).toBe("R1");
    expect(summary.loops.retyped[0]?.after.label).toBe("B1");
    expect(summary.loops.retyped[0]?.after.name).toBe("Word of mouth spiral");
  });

  it("reports broken loops and restores number and name when the loop re-forms", () => {
    const start = run(empty(), firstDraft).diagram;
    const broken = run(start, [{ op: "removeLink", link: "l2" }]);
    expect(broken.summary.loops.broken).toMatchObject([{ key: "v1>v2", label: "R1" }]);
    const restored = run(broken.diagram, [{ op: "addLink", from: "v2", to: "v1", polarity: "+" }]);
    expect(restored.summary.loops.created).toMatchObject([
      { key: "v1>v2", label: "R1", name: "Word of mouth spiral" },
    ]);
  });

  it("orphans the loops through a removed variable", () => {
    const start = run(empty(), firstDraft).diagram;
    const { diagram, summary } = run(start, [{ op: "removeVariable", variable: "v2" }]);
    expect(summary.loops.broken).toHaveLength(1);
    expect(diagram.loops["v1>v2"]?.name).toBe("Word of mouth spiral");
  });

  it("rejects a variable-list name that depends on a rejected variable", () => {
    const { rejected } = run(empty(), [
      { op: "addVariable", tempId: "t1", name: "" },
      { op: "nameLoop", loop: ["t1", "t1"], name: "X" },
    ]);
    expect(rejected).toEqual([
      { index: 0, reason: "name is empty" },
      { index: 1, reason: "depends on rejected command (t1)" },
    ]);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm test src/commands/loops.test.ts`
Expected: FAIL — rejections read "naming a loop by its variables is not supported yet".

- [ ] **Step 3: Implement**

In `src/commands/apply.ts`, replace the whole `applyDeferredLoopNames` function with:

```ts
/**
 * Names loops given as variable lists. Runs after all other commands so a batch
 * can create a loop and name it; every consecutive pair (and last -> first) must be
 * linked in the final draft. Works for loops beyond the analysis cap too.
 */
function applyDeferredLoopNames(
  draft: Diagram,
  deferred: { index: number; refs: string[]; name: string }[],
  resolveVariable: (ref: string) => Resolved,
  rejected: Rejection[],
): void {
  for (const item of deferred) {
    const ids: string[] = [];
    let error: string | null = null;
    for (const ref of item.refs) {
      const resolved = resolveVariable(ref);
      if ("error" in resolved) {
        error = resolved.error;
        break;
      }
      ids.push(resolved.id);
    }
    if (!error && new Set(ids).size !== ids.length) error = "loop lists a variable twice";
    if (!error) {
      for (let i = 0; i < ids.length; i++) {
        const from = ids[i]!;
        const to = ids[(i + 1) % ids.length]!;
        if (!Object.values(draft.links).some((l) => l.from === from && l.to === to)) {
          error = `no link from ${from} to ${to}`;
          break;
        }
      }
    }
    if (error) {
      rejected.push({ index: item.index, reason: error });
      continue;
    }
    const key = canonicalKey(ids);
    draft.loops[key] = { ...(draft.loops[key] ?? { numbers: {} }), name: item.name };
  }
}
```

Also add this import at the top of `src/commands/apply.ts` (first line of the imports):

```ts
import { canonicalKey } from "@/analysis/canonical";
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test src/commands`
Expected: PASS (Task 7 and Task 8 tests).

- [ ] **Step 5: Full check and commit**

```bash
pnpm typecheck && pnpm lint && pnpm test
git add src/commands
git commit -m "feat(commands): support naming loops by variables and loop change summaries

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Property tests for the command engine

**Files:**

- Test: `src/commands/apply.property.test.ts`

**Interfaces:**

- Consumes: `applyBatch` (Tasks 7–8), `checkInvariants`, `diagramSchema` (Task 3), `findLoops`, `labelLoops` (Tasks 5–6).
- Produces: confidence that no sequence of commands can produce an invalid diagram.

- [ ] **Step 1: Write the property tests**

`src/commands/apply.property.test.ts`:

```ts
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { findLoops } from "@/analysis/loops";
import { labelLoops } from "@/analysis/numbering";
import { createEmptyDiagram } from "@/model/diagram";
import { checkInvariants } from "@/model/invariants";
import { diagramSchema, type Diagram } from "@/model/schema";
import { FIXED_ID, T0, T1 } from "@/test/fixtures";
import { applyBatch } from "./apply";

const varRef = fc.oneof(
  fc.integer({ min: 1, max: 8 }).map((n) => `v${n}`),
  fc.integer({ min: 1, max: 4 }).map((n) => `t${n}`),
);
const linkRef = fc.integer({ min: 1, max: 12 }).map((n) => `l${n}`);
const shortName = fc.constantFrom("A", "B", "C", "D", "a", " b ", "Wait time", "");

const commandArb = fc.oneof(
  fc.record({
    op: fc.constant("addVariable"),
    tempId: fc.integer({ min: 1, max: 4 }).map((n) => `t${n}`),
    name: shortName,
  }),
  fc.record({ op: fc.constant("updateVariable"), variable: varRef, name: shortName }),
  fc.record({ op: fc.constant("removeVariable"), variable: varRef }),
  fc.record({
    op: fc.constant("addLink"),
    from: varRef,
    to: varRef,
    polarity: fc.constantFrom("+", "-"),
  }),
  fc.record({ op: fc.constant("updateLink"), link: linkRef, polarity: fc.constantFrom("+", "-") }),
  fc.record({ op: fc.constant("removeLink"), link: linkRef }),
  fc.record({
    op: fc.constant("nameLoop"),
    loop: fc.oneof(
      fc.constantFrom("R1", "R2", "B1"),
      fc.array(varRef, { minLength: 2, maxLength: 4 }),
    ),
    name: fc.constantFrom("Growth", "Limit"),
  }),
);

const batchesArb = fc.array(fc.array(commandArb, { maxLength: 8 }), { minLength: 1, maxLength: 6 });

function runAll(batches: unknown[][]): Diagram[] {
  let d = createEmptyDiagram({ id: FIXED_ID, now: T0 });
  const history = [d];
  for (const batch of batches) {
    d = applyBatch(d, batch, { source: "ai", now: T1 }).diagram;
    history.push(d);
  }
  return history;
}

describe("applyBatch properties", () => {
  it("never produces a diagram that breaks the schema or invariants", () => {
    fc.assert(
      fc.property(batchesArb, (batches) => {
        for (const d of runAll(batches)) {
          expect(checkInvariants(d)).toEqual([]);
          expect(diagramSchema.safeParse(d).success).toBe(true);
        }
      }),
    );
  });

  it("never reuses a removed variable or link id", () => {
    fc.assert(
      fc.property(batchesArb, (batches) => {
        const ids = (d: Diagram) => [...Object.keys(d.variables), ...Object.keys(d.links)];
        const removed = new Set<string>();
        let previous: Diagram | undefined;
        for (const d of runAll(batches)) {
          for (const id of ids(d)) expect(removed.has(id)).toBe(false);
          if (previous) {
            const current = new Set(ids(d));
            for (const id of ids(previous)) if (!current.has(id)) removed.add(id);
          }
          previous = d;
        }
      }),
    );
  });

  it("gives every current loop a label of its current type", () => {
    fc.assert(
      fc.property(batchesArb, (batches) => {
        const d = runAll(batches).at(-1)!;
        for (const loop of labelLoops(d, findLoops(d))) {
          expect(loop.label).toMatch(new RegExp(`^${loop.type}[1-9]\\d*$`));
        }
      }),
    );
  });

  it("leaves the input diagram untouched", () => {
    fc.assert(
      fc.property(batchesArb, (batches) => {
        const history = runAll(batches.slice(0, -1));
        const before = history.at(-1)!;
        const snapshot = structuredClone(before);
        applyBatch(before, batches.at(-1)!, { source: "ai", now: T1 });
        expect(before).toEqual(snapshot);
      }),
    );
  });
});
```

- [ ] **Step 2: Run the property tests**

Run: `pnpm test src/commands/apply.property.test.ts`
Expected: PASS. If a property fails, fast-check prints the smallest failing batch sequence: fix the bug in `apply.ts` (not the test), add that sequence as a regular example test in `apply.test.ts`, and re-run.

- [ ] **Step 3: Full check and commit**

```bash
pnpm typecheck && pnpm lint && pnpm test
git add src/commands
git commit -m "test(commands): add property tests for the command engine

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 4: Push and confirm CI**

```bash
git push
gh run list --limit 1
```

Expected: the latest CI run for `main` is `completed` / `success` (wait for it if it is still running; if it fails, open it with `gh run view --log-failed`, fix, and push again).

---

## Done when

- `pnpm typecheck && pnpm lint && pnpm test && pnpm build` pass locally and in CI.
- `src/model`, `src/analysis`, `src/commands` contain no imports from `react`, `next`, or browser/network APIs (check: `grep -rE "from \"(react|next)" src/model src/analysis src/commands` prints nothing).
- Spec §4 (data model, caps, invariants, loop numbering, analysis cap) and §5 (commands, validation rules, batch semantics) are implemented and covered by tests; undo/redo (§5) is deferred to Plan 2's store.
