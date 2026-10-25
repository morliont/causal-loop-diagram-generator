import { describe, expect, it } from "vitest";
import { CURRENT_SCHEMA_VERSION } from "@/model/migrations";
import { buildSampleDiagram } from "@/sample/supportOverload";
import {
  newSharedId,
  parseRecord,
  parseSharedRef,
  pushWriter,
  recordTooLarge,
  SHARED_ID,
  type SharedRecord,
} from "./record";

const ID = "AbCdEfGhIjKlMnOpQrStUv";

function sampleRecord(): SharedRecord {
  const now = "2026-10-24T10:00:00.000Z";
  return {
    id: ID,
    rev: 1,
    diagram: buildSampleDiagram(),
    writers: [{ rev: 1, by: "agent" }],
    createdAt: now,
    updatedAt: now,
    lastAccessAt: now,
  };
}

describe("newSharedId", () => {
  it("matches SHARED_ID and is distinct across 1,000 calls", () => {
    const ids = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      const id = newSharedId();
      expect(id).toMatch(SHARED_ID);
      ids.add(id);
    }
    expect(ids.size).toBe(1000);
  });
});

describe("parseSharedRef", () => {
  const accepted: [string, string][] = [
    ["bare id", ID],
    ["site link", `https://loops.thijsmorlion.com/d/${ID}`],
    ["trailing slash", `https://loops.thijsmorlion.com/d/${ID}/`],
    ["query", `https://loops.thijsmorlion.com/d/${ID}?x=1`],
    ["fragment", `https://loops.thijsmorlion.com/d/${ID}#f`],
    ["surrounding whitespace", `  https://loops.thijsmorlion.com/d/${ID}\n`],
    ["http", `http://loops.thijsmorlion.com/d/${ID}`],
    ["vercel preview host", `https://loops-git-branch-morliont.vercel.app/d/${ID}`],
  ];
  it.each(accepted)("accepts %s", (_name, input) => {
    expect(parseSharedRef(input)).toEqual({ ok: true, value: ID });
  });

  it("rejects text that is not a link or id", () => {
    expect(parseSharedRef("hello")).toEqual({
      ok: false,
      error: "That is not a diagram link or id.",
    });
  });

  it("rejects a link whose id has the wrong length", () => {
    expect(parseSharedRef("https://loops.thijsmorlion.com/d/short").ok).toBe(false);
  });
});

describe("parseRecord", () => {
  it("accepts a current-version record", () => {
    const parsed = parseRecord(JSON.parse(JSON.stringify(sampleRecord())));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.value.diagram.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it("accepts a record with agentBase", () => {
    const record = { ...sampleRecord(), agentBase: { rev: 1, diagram: buildSampleDiagram() } };
    expect(parseRecord(JSON.parse(JSON.stringify(record))).ok).toBe(true);
  });

  it("returns err, not a throw, for a diagram from a newer schema version", () => {
    const record = sampleRecord();
    const raw = JSON.parse(JSON.stringify(record));
    raw.diagram.schemaVersion = CURRENT_SCHEMA_VERSION + 1;
    expect(parseRecord(raw).ok).toBe(false);
  });

  it("returns err for a newer-version agentBase diagram", () => {
    const raw = JSON.parse(
      JSON.stringify({ ...sampleRecord(), agentBase: { rev: 1, diagram: buildSampleDiagram() } }),
    );
    raw.agentBase.diagram.schemaVersion = CURRENT_SCHEMA_VERSION + 1;
    expect(parseRecord(raw).ok).toBe(false);
  });

  it("returns err for malformed input", () => {
    expect(parseRecord(null).ok).toBe(false);
    expect(parseRecord({ ...sampleRecord(), id: "nope" }).ok).toBe(false);
    expect(parseRecord({ ...sampleRecord(), rev: 0 }).ok).toBe(false);
  });
});

describe("recordTooLarge", () => {
  it("is false for a normal record and true over 128 KB", () => {
    const record = sampleRecord();
    expect(recordTooLarge(record)).toBe(false);
    const big = { ...record, diagram: { ...record.diagram, context: "x".repeat(140_000) } };
    expect(recordTooLarge(big)).toBe(true);
  });
});

describe("pushWriter", () => {
  it("appends the revision's writer and keeps the last 20", () => {
    let record = sampleRecord();
    for (let rev = 2; rev <= 30; rev++) {
      record = { ...record, rev };
      record = { ...record, writers: pushWriter(record, rev % 2 ? "site" : "agent") };
    }
    expect(record.writers).toHaveLength(20);
    expect(record.writers[0]?.rev).toBe(11);
    expect(record.writers[19]).toEqual({ rev: 30, by: "agent" });
  });
});
