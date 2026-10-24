import type { Diagram } from "@/model/schema";
import { recordTooLarge, type SharedRecord } from "./record";

export type WriteOutcome =
  | { ok: true; record: SharedRecord }
  | { ok: false; reason: "conflict" | "missing" | "full" | "tooLarge" };

export const DEFAULT_MAX_RECORDS = 20_000;

/** Storage for shared diagrams. Every read and write resets the record's 90-day TTL. */
export interface SharedRepo {
  /** The record, or null. Resets the TTL. */
  get(id: string): Promise<SharedRecord | null>;
  /** Just the revision, or null. Resets the TTL. */
  getRev(id: string): Promise<number | null>;
  /** Stores a new record: "conflict" if the id exists, "full" at the record cap. */
  create(r: SharedRecord): Promise<WriteOutcome>;
  /** Compare-and-set on the stored rev. `next.rev` must be `expectedRev + 1`. */
  replace(id: string, expectedRev: number, next: SharedRecord): Promise<WriteOutcome>;
  /**
   * Records what an LLM last saw. Bookkeeping only: the revision is unchanged. Only moves
   * forward: writes only if `rev > (agentBase?.rev ?? 0)` and `rev <= current rev`, else
   * returns false (also for a missing id). A shared-store implementation must check and
   * write atomically. Also false when the record would exceed the size cap.
   */
  setAgentBase(id: string, rev: number, diagram: Diagram): Promise<boolean>;
  remove(id: string): Promise<boolean>;
}

/** In-memory repository for tests and local development. It ignores the TTL. */
export function createMemoryRepo(opts: { maxRecords?: number } = {}): SharedRepo {
  const maxRecords = opts.maxRecords ?? DEFAULT_MAX_RECORDS;
  const records = new Map<string, SharedRecord>();

  return {
    async get(id) {
      const record = records.get(id);
      return record ? structuredClone(record) : null;
    },
    async getRev(id) {
      return records.get(id)?.rev ?? null;
    },
    async create(r) {
      if (recordTooLarge(r)) return { ok: false, reason: "tooLarge" };
      if (records.has(r.id)) return { ok: false, reason: "conflict" };
      if (records.size >= maxRecords) return { ok: false, reason: "full" };
      records.set(r.id, structuredClone(r));
      return { ok: true, record: structuredClone(r) };
    },
    async replace(id, expectedRev, next) {
      if (next.id !== id) throw new Error(`replace: next.id ${next.id} is not ${id}`);
      if (next.rev !== expectedRev + 1) {
        throw new Error(`replace: next.rev ${next.rev} is not expectedRev ${expectedRev} + 1`);
      }
      if (recordTooLarge(next)) return { ok: false, reason: "tooLarge" };
      const current = records.get(id);
      if (!current) return { ok: false, reason: "missing" };
      if (current.rev !== expectedRev) return { ok: false, reason: "conflict" };
      records.set(id, structuredClone(next));
      return { ok: true, record: structuredClone(next) };
    },
    async setAgentBase(id, rev, diagram) {
      const current = records.get(id);
      if (!current) return false;
      if (rev <= (current.agentBase?.rev ?? 0) || rev > current.rev) return false;
      const updated = { ...current, agentBase: structuredClone({ rev, diagram }) };
      if (recordTooLarge(updated)) return false;
      records.set(id, updated);
      return true;
    },
    async remove(id) {
      return records.delete(id);
    },
  };
}
