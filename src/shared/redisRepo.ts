import type { Redis } from "@upstash/redis";
import type { Diagram } from "@/model/schema";
import { MAX_RECORD_BYTES, parseRecord, recordTooLarge, type SharedRecord } from "./record";
import type { SharedRepo, WriteOutcome } from "./repo";

/** 90 days. Every read and write sets it again. */
const TTL_SECONDS = 7_776_000;

/**
 * A record is one Redis hash, so the scripts can compare revisions without decoding JSON
 * (Lua's cjson turns empty arrays into objects and would corrupt the diagram):
 *   rev        the revision, as a number string
 *   record     JSON of the record without agentBase
 *   agentRev   the agent base revision (absent when there is no agent base)
 *   agentBase  JSON of the agent base's diagram (absent when there is none)
 */

// KEYS[1] key; ARGV: ttl, maxRecords, key prefix ("" = whole database), then field/value pairs.
const CREATE = `
if redis.call('EXISTS', KEYS[1]) == 1 then return 'conflict' end
local count = 0
if ARGV[3] == '' then
  count = redis.call('DBSIZE')
else
  local cursor = '0'
  repeat
    local res = redis.call('SCAN', cursor, 'MATCH', ARGV[3] .. '*', 'COUNT', 1000)
    cursor = res[1]
    count = count + #res[2]
  until cursor == '0'
end
if count >= tonumber(ARGV[2]) then return 'full' end
redis.call('HSET', KEYS[1], unpack(ARGV, 4))
redis.call('EXPIRE', KEYS[1], ARGV[1])
return 'ok'
`;

// KEYS[1] key; ARGV: ttl, expectedRev, "1" if the new record has an agent base else "0", then
// field/value pairs. The new fields are written first and the hash is never deleted, because
// a script does not roll back: if HSET fails on OOM or quota, the old record must survive.
// An agent base the new record no longer has is removed afterwards.
const REPLACE = `
local rev = redis.call('HGET', KEYS[1], 'rev')
if not rev then return 'missing' end
if tonumber(rev) ~= tonumber(ARGV[2]) then return 'conflict' end
redis.call('HSET', KEYS[1], unpack(ARGV, 4))
if ARGV[3] == '0' then redis.call('HDEL', KEYS[1], 'agentRev', 'agentBase') end
redis.call('EXPIRE', KEYS[1], ARGV[1])
return 'ok'
`;

// KEYS[1] key; ARGV: ttl, rev, agentBase diagram JSON, byte budget. Forward-only and size
// check, read, compare and write all happen in this one script. It also sets the TTL again,
// like every other write. Lua's # counts bytes, like recordTooLarge. The budget is
// MAX_RECORD_BYTES minus the JSON the agent base adds around its diagram, so
// #record + #diagram > budget is the same as the whole record being over the cap.
const SET_AGENT_BASE = `
local rev = redis.call('HGET', KEYS[1], 'rev')
if not rev then return 0 end
local base = redis.call('HGET', KEYS[1], 'agentRev')
local newRev = tonumber(ARGV[2])
local record = redis.call('HGET', KEYS[1], 'record')
if #record + #ARGV[3] > tonumber(ARGV[4]) then return 0 end
if newRev <= (tonumber(base) or 0) or newRev > tonumber(rev) then return 0 end
redis.call('HSET', KEYS[1], 'agentRev', ARGV[2], 'agentBase', ARGV[3])
redis.call('EXPIRE', KEYS[1], ARGV[1])
return 1
`;

// KEYS[1] key. The two JSON fields, with the TTL set again.
const GET = `
local v = redis.call('HMGET', KEYS[1], 'record', 'agentRev', 'agentBase')
if not v[1] then return false end
redis.call('EXPIRE', KEYS[1], ARGV[1])
return v
`;

// KEYS[1] key. Just the revision, with the TTL set again.
const GET_REV = `
local rev = redis.call('HGET', KEYS[1], 'rev')
if not rev then return false end
redis.call('EXPIRE', KEYS[1], ARGV[1])
return tonumber(rev)
`;

/** Upstash error texts for a database that is out of memory or over its command quota. */
const FULL_ERROR = /\bOOM\b|max (daily )?requests?|max data size|quota/i;

/** Upstash may parse a JSON string reply for us; accept both shapes. */
function asJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function fields(r: SharedRecord): string[] {
  const { agentBase, ...rest } = r;
  const out = ["rev", String(r.rev), "record", JSON.stringify(rest)];
  if (agentBase) {
    out.push("agentRev", String(agentBase.rev), "agentBase", JSON.stringify(agentBase.diagram));
  }
  return out;
}

/**
 * Upstash Redis repository. Keys are `${prefix}diagram:{id}`. The record cap counts every
 * key in the database (DBSIZE), rate-limit keys included: an accepted approximation. With
 * a non-empty `prefix` (tests, so runs do not see each other) only keys under it count.
 */
export function createRedisRepo(
  redis: Redis,
  opts: { maxRecords: number; prefix?: string },
): SharedRepo {
  const prefix = opts.prefix ?? "";
  const keyOf = (id: string) => `${prefix}diagram:${id}`;

  /** Maps a full or over-quota database to "full"; anything else is a real failure. */
  async function guarded<T>(run: () => Promise<T>, onFull: T): Promise<T> {
    try {
      return await run();
    } catch (e) {
      if (e instanceof Error && FULL_ERROR.test(e.message)) return onFull;
      throw e;
    }
  }

  const full: WriteOutcome = { ok: false, reason: "full" };

  async function get(id: string): Promise<SharedRecord | null> {
    const raw = await redis.eval<[number], unknown>(GET, [keyOf(id)], [TTL_SECONDS]);
    if (!Array.isArray(raw)) return null;
    const [record, agentRev, agentBase] = raw.map(asJson);
    const parsed = parseRecord(
      agentBase == null
        ? record
        : { ...(record as object), agentBase: { rev: Number(agentRev), diagram: agentBase } },
    );
    if (!parsed.ok) throw new Error(`Stored record ${id} is invalid: ${parsed.error}`);
    return parsed.value;
  }

  return {
    get,
    async getRev(id) {
      const rev = await redis.eval<[number], unknown>(GET_REV, [keyOf(id)], [TTL_SECONDS]);
      return typeof rev === "number" ? rev : null;
    },
    async create(r) {
      if (recordTooLarge(r)) return { ok: false, reason: "tooLarge" };
      const args = [TTL_SECONDS, opts.maxRecords, prefix, ...fields(r)];
      const result = await guarded(
        () => redis.eval<(string | number)[], string>(CREATE, [keyOf(r.id)], args),
        "full",
      );
      if (result === "ok") return { ok: true, record: structuredClone(r) };
      return result === "conflict" ? { ok: false, reason: "conflict" } : full;
    },
    async replace(id, expectedRev, next) {
      if (next.id !== id) throw new Error(`replace: next.id ${next.id} is not ${id}`);
      if (next.rev !== expectedRev + 1) {
        throw new Error(`replace: next.rev ${next.rev} is not expectedRev ${expectedRev} + 1`);
      }
      if (recordTooLarge(next)) return { ok: false, reason: "tooLarge" };
      const args = [TTL_SECONDS, expectedRev, next.agentBase ? "1" : "0", ...fields(next)];
      const result = await guarded(
        () => redis.eval<(string | number)[], string>(REPLACE, [keyOf(id)], args),
        "full",
      );
      if (result === "ok") return { ok: true, record: structuredClone(next) };
      if (result === "missing") return { ok: false, reason: "missing" };
      return result === "conflict" ? { ok: false, reason: "conflict" } : full;
    },
    async setAgentBase(id, rev, diagram: Diagram) {
      // JSON.stringify(record) = recordJson minus its closing brace, plus this wrapper, plus
      // the diagram, plus the closing brace: so the wrapper's bytes are what the budget loses.
      const diagramJson = JSON.stringify(diagram);
      const wrapper = new TextEncoder().encode(`,"agentBase":{"rev":${rev},"diagram":}`).length;
      const budget = MAX_RECORD_BYTES - wrapper;
      const args = [TTL_SECONDS, rev, diagramJson, budget];
      const result = await guarded(
        () => redis.eval<(string | number)[], number>(SET_AGENT_BASE, [keyOf(id)], args),
        0,
      );
      return result === 1;
    },
    async remove(id) {
      return (await redis.del(keyOf(id))) > 0;
    },
  };
}
