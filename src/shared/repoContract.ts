import { describe, expect, it } from "vitest";
import { buildSampleDiagram } from "@/sample/supportOverload";
import { createEmptyDiagram } from "@/model/diagram";
import { newSharedId, type SharedRecord } from "./record";
import type { SharedRepo } from "./repo";

function emptyDiagram(title: string) {
  return createEmptyDiagram({ id: "d1", now: "2026-10-24T10:00:00.000Z", title });
}

/** A record at rev 1 with a fresh id, ready to create. */
export function makeRecord(overrides: Partial<SharedRecord> = {}): SharedRecord {
  const now = "2026-10-24T10:00:00.000Z";
  return {
    id: newSharedId(),
    rev: 1,
    diagram: buildSampleDiagram(),
    writers: [{ rev: 1, by: "agent" }],
    createdAt: now,
    updatedAt: now,
    lastAccessAt: now,
    ...overrides,
  };
}

/**
 * The behaviour every SharedRepo implementation must have. `make` returns a fresh, empty
 * repo; the memory repo and the Upstash repo both run this suite.
 */
export function describeRepo(name: string, make: (opts?: { maxRecords?: number }) => SharedRepo) {
  describe(name, () => {
    it("creates, then gets the same record", async () => {
      const repo = make();
      const record = makeRecord();
      expect(await repo.create(record)).toEqual({ ok: true, record });
      expect(await repo.get(record.id)).toEqual(record);
      expect(await repo.getRev(record.id)).toBe(1);
    });

    it("returns null for an unknown id", async () => {
      const repo = make();
      expect(await repo.get(newSharedId())).toBeNull();
      expect(await repo.getRev(newSharedId())).toBeNull();
    });

    it("refuses to create over an existing id", async () => {
      const repo = make();
      const record = makeRecord();
      await repo.create(record);
      expect(await repo.create(record)).toEqual({ ok: false, reason: "conflict" });
    });

    it("replaces at the expected revision", async () => {
      const repo = make();
      const record = makeRecord();
      await repo.create(record);
      const next = { ...record, rev: 2, diagram: emptyDiagram("Second") };
      expect(await repo.replace(record.id, 1, next)).toEqual({ ok: true, record: next });
      expect(await repo.get(record.id)).toEqual(next);
      expect(await repo.getRev(record.id)).toBe(2);
    });

    it("returns conflict for a wrong expected revision and keeps the stored record", async () => {
      const repo = make();
      const record = makeRecord();
      await repo.create(record);
      const next = { ...record, rev: 6 };
      expect(await repo.replace(record.id, 5, next)).toEqual({ ok: false, reason: "conflict" });
      expect(await repo.get(record.id)).toEqual(record);
    });

    it("returns missing when replacing an unknown id", async () => {
      const repo = make();
      const record = makeRecord();
      expect(await repo.replace(record.id, 1, { ...record, rev: 2 })).toEqual({
        ok: false,
        reason: "missing",
      });
    });

    it("throws when next.rev is not expectedRev + 1", async () => {
      const repo = make();
      const record = makeRecord();
      await repo.create(record);
      await expect(repo.replace(record.id, 1, { ...record, rev: 5 })).rejects.toThrow();
    });

    it("throws when next.id differs from the id being replaced", async () => {
      const repo = make();
      const record = makeRecord();
      await repo.create(record);
      const other = { ...record, id: newSharedId(), rev: 2 };
      await expect(repo.replace(record.id, 1, other)).rejects.toThrow();
      expect(await repo.get(record.id)).toEqual(record);
      expect(await repo.get(other.id)).toBeNull();
    });

    it("returns full when the record cap is reached, but still replaces", async () => {
      const repo = make({ maxRecords: 2 });
      const first = makeRecord();
      expect((await repo.create(first)).ok).toBe(true);
      expect((await repo.create(makeRecord())).ok).toBe(true);
      expect(await repo.create(makeRecord())).toEqual({ ok: false, reason: "full" });
      expect((await repo.replace(first.id, 1, { ...first, rev: 2 })).ok).toBe(true);
    });

    it("returns tooLarge for a record over 128 KB on create and replace", async () => {
      const repo = make();
      const record = makeRecord();
      const big = (r: SharedRecord) => ({
        ...r,
        diagram: { ...r.diagram, context: "x".repeat(140_000) },
      });
      expect(await repo.create(big(record))).toEqual({ ok: false, reason: "tooLarge" });
      expect(await repo.get(record.id)).toBeNull();
      await repo.create(record);
      expect(await repo.replace(record.id, 1, big({ ...record, rev: 2 }))).toEqual({
        ok: false,
        reason: "tooLarge",
      });
      expect(await repo.getRev(record.id)).toBe(1);
    });

    it("checks size before existence on create and replace", async () => {
      const repo = make();
      const record = makeRecord();
      const big = { ...record, diagram: { ...record.diagram, context: "x".repeat(140_000) } };
      await repo.create(record);
      expect(await repo.create(big)).toEqual({ ok: false, reason: "tooLarge" });
      const missing = { ...big, id: newSharedId(), rev: 2 };
      expect(await repo.replace(missing.id, 1, missing)).toEqual({ ok: false, reason: "tooLarge" });
      expect(await repo.replace(record.id, 7, { ...big, rev: 8 })).toEqual({
        ok: false,
        reason: "tooLarge",
      });
    });

    it("sets the agent base without changing the revision", async () => {
      const repo = make();
      const record = makeRecord();
      await repo.create(record);
      const seen = emptyDiagram("Seen");
      expect(await repo.setAgentBase(record.id, 1, seen)).toBe(true);
      const stored = await repo.get(record.id);
      expect(stored?.agentBase).toEqual({ rev: 1, diagram: seen });
      expect(stored?.rev).toBe(1);
    });

    it("only moves the agent base forward and never beyond the current revision", async () => {
      const repo = make();
      const record = makeRecord();
      await repo.create(record);
      await repo.replace(record.id, 1, { ...record, rev: 2 });
      const newer = emptyDiagram("Newer");
      expect(await repo.setAgentBase(record.id, 2, newer)).toBe(true);
      expect(await repo.setAgentBase(record.id, 1, emptyDiagram("Older"))).toBe(false);
      expect(await repo.setAgentBase(record.id, 2, emptyDiagram("Same"))).toBe(false);
      expect(await repo.setAgentBase(record.id, 3, emptyDiagram("Future"))).toBe(false);
      expect((await repo.get(record.id))?.agentBase).toEqual({ rev: 2, diagram: newer });
    });

    it("refuses an agent base that would push the record over 128 KB", async () => {
      const repo = make();
      const record = makeRecord();
      await repo.create(record);
      const huge = { ...emptyDiagram("Huge"), context: "x".repeat(140_000) };
      expect(await repo.setAgentBase(record.id, 1, huge)).toBe(false);
      expect(await repo.get(record.id)).toEqual(record);
    });

    it("returns false when setting the agent base of a missing id", async () => {
      const repo = make();
      expect(await repo.setAgentBase(newSharedId(), 1, emptyDiagram("x"))).toBe(false);
    });

    it("removes, then get returns null", async () => {
      const repo = make();
      const record = makeRecord();
      await repo.create(record);
      expect(await repo.remove(record.id)).toBe(true);
      expect(await repo.get(record.id)).toBeNull();
      expect(await repo.remove(record.id)).toBe(false);
    });

    it("does not share state with the caller's objects", async () => {
      const repo = make();
      const record = makeRecord();
      await repo.create(record);
      record.diagram.title = "mutated";
      const stored = await repo.get(record.id);
      expect(stored?.diagram.title).not.toBe("mutated");
      if (stored) stored.diagram.title = "mutated again";
      expect((await repo.get(record.id))?.diagram.title).not.toBe("mutated again");
    });
  });
}
