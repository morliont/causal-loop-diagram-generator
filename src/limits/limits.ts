import { Ratelimit } from "@upstash/ratelimit";
import type { Redis } from "@upstash/redis";

export type LimitKind = "diagramWrite" | "dailyCreate" | "siteIp" | "site404";

/** Rate limits and fuses (spec §9.1). `allow` counts the call and says whether it may go ahead. */
export interface Limits {
  allow(kind: LimitKind, key: string): Promise<boolean>;
  /** True when a sliding-window budget is spent. Peeks: counts nothing, creates no key. */
  exhausted(kind: Exclude<LimitKind, "dailyCreate">, key: string): Promise<boolean>;
}

export const allowAll: Limits = { allow: async () => true, exhausted: async () => false };

export interface LimitsConfig {
  /** Writes per diagram per minute. */
  diagramWrite: number;
  /** New diagrams per UTC day, all callers together (key "global"). */
  dailyCreate: number;
  /** Site API requests per IP per minute. */
  siteIp: number;
  /** Site 404s per IP per hour. */
  site404: number;
}

export const DEFAULT_LIMITS: LimitsConfig = {
  diagramWrite: 30,
  dailyCreate: 300,
  siteIp: 120,
  site404: 30,
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** The sliding windows. `dailyCreate` is a fixed UTC-day counter and handled apart. */
const WINDOWS = {
  diagramWrite: { ms: MINUTE, text: "1 m" },
  siteIp: { ms: MINUTE, text: "1 m" },
  site404: { ms: HOUR, text: "1 h" },
} as const;

const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** In-process limits for tests and local development. `clock` returns epoch milliseconds. */
export function createMemoryLimits(
  clock: () => number,
  config: LimitsConfig = DEFAULT_LIMITS,
): Limits {
  const hits = new Map<string, number[]>();
  const daily = new Map<string, number>();

  return {
    async allow(kind, key) {
      const now = clock();
      if (kind === "dailyCreate") {
        const dayKey = `${utcDay(now)}:${key}`;
        const count = (daily.get(dayKey) ?? 0) + 1;
        daily.set(dayKey, count);
        return count <= config.dailyCreate;
      }
      const { ms } = WINDOWS[kind];
      const mapKey = `${kind}:${key}`;
      // Sliding window log: only refused calls are not recorded, so a refused caller
      // is let in again as soon as the oldest allowed call leaves the window.
      const recent = (hits.get(mapKey) ?? []).filter((t) => t > now - ms);
      const allowed = recent.length < config[kind];
      if (allowed) recent.push(now);
      hits.set(mapKey, recent);
      return allowed;
    },
    async exhausted(kind, key) {
      const recent = (hits.get(`${kind}:${key}`) ?? []).filter(
        (t) => t > clock() - WINDOWS[kind].ms,
      );
      return recent.length >= config[kind];
    },
  };
}

/** Limits shared across serverless instances, kept in Upstash Redis. */
export function createUpstashLimits(redis: Redis, config: LimitsConfig = DEFAULT_LIMITS): Limits {
  const limiters = {
    diagramWrite: sliding(redis, "diagramWrite", config.diagramWrite),
    siteIp: sliding(redis, "siteIp", config.siteIp),
    site404: sliding(redis, "site404", config.site404),
  };

  return {
    async allow(kind, key) {
      if (kind === "dailyCreate") {
        const redisKey = `limit:create:${utcDay(Date.now())}:${key}`;
        // One transaction, so the counter never exists without its expiry. Two days, so the
        // key outlives its UTC day whatever the clock skew.
        const [count] = await redis
          .multi()
          .incr(redisKey)
          .expire(redisKey, 2 * 24 * 60 * 60)
          .exec<[number, number]>();
        return count <= config.dailyCreate;
      }
      const { success } = await limiters[kind].limit(key);
      return success;
    },
    async exhausted(kind, key) {
      const { remaining } = await limiters[kind].getRemaining(key);
      return remaining <= 0;
    },
  };
}

function sliding(redis: Redis, kind: keyof typeof WINDOWS, max: number): Ratelimit {
  return new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(max, WINDOWS[kind].text),
    prefix: `limit:${kind}`,
  });
}
