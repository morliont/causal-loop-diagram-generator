import { Redis } from "@upstash/redis";
import {
  createMemoryLimits,
  createUpstashLimits,
  DEFAULT_LIMITS,
  type Limits,
  type LimitsConfig,
} from "@/limits/limits";
import { createRedisRepo } from "./redisRepo";
import { createMemoryRepo, DEFAULT_MAX_RECORDS, type SharedRepo } from "./repo";

/** A positive integer from the environment, or the default when unset or not a number. */
function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (Number.isInteger(n) && n > 0) return n;
  console.warn(`${name} is not a positive integer; using the default ${fallback}.`);
  return fallback;
}

function limitsConfig(): LimitsConfig {
  return {
    diagramWrite: intFromEnv("LIMIT_DIAGRAM_WRITE_PER_MIN", DEFAULT_LIMITS.diagramWrite),
    dailyCreate: intFromEnv("LIMIT_DAILY_CREATE", DEFAULT_LIMITS.dailyCreate),
    siteIp: intFromEnv("LIMIT_SITE_IP_PER_MIN", DEFAULT_LIMITS.siteIp),
    site404: intFromEnv("LIMIT_SITE_404_PER_HOUR", DEFAULT_LIMITS.site404),
  };
}

function upstash(): Redis | null {
  // The Vercel marketplace integration may name them KV_REST_API_*.
  const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
  if (url && token) return new Redis({ url, token });
  // Previews run as production but have no database of their own (one free Upstash
  // database, for production): they keep shared diagrams in memory.
  if (process.env.NODE_ENV === "production" && process.env.VERCEL_ENV !== "preview") {
    throw new Error(
      "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be set in production",
    );
  }
  return null;
}

// One instance per server process. In development the memory versions are kept on
// globalThis, so hot reloads and separate route bundles share one store.
const globals = globalThis as typeof globalThis & {
  __sharedRepo?: SharedRepo;
  __sharedLimits?: Limits;
};

/** Upstash when configured, otherwise in memory (development, previews and tests). */
export function getRepo(): SharedRepo {
  const redis = upstash();
  if (redis) {
    return createRedisRepo(redis, {
      maxRecords: intFromEnv("MAX_RECORDS", DEFAULT_MAX_RECORDS),
    });
  }
  return (globals.__sharedRepo ??= createMemoryRepo({
    maxRecords: intFromEnv("MAX_RECORDS", DEFAULT_MAX_RECORDS),
  }));
}

export function getLimits(): Limits {
  const redis = upstash();
  if (redis) return createUpstashLimits(redis, limitsConfig());
  return (globals.__sharedLimits ??= createMemoryLimits(Date.now, limitsConfig()));
}

/**
 * The public origin without a trailing slash. A Vercel preview uses its own URL (its records
 * live in the preview database), otherwise PUBLIC_BASE_URL. Missing in production: one error
 * line naming the variable, then a throw; pages use publicOrigin(), which falls back.
 */
export function baseUrl(): string {
  if (process.env.VERCEL_ENV === "preview") {
    const host = process.env.VERCEL_BRANCH_URL || process.env.VERCEL_URL;
    if (host) return `https://${host}`;
  }
  const url = process.env.PUBLIC_BASE_URL;
  if (url) return url.replace(/\/+$/, "");
  if (process.env.NODE_ENV === "production") {
    console.error("PUBLIC_BASE_URL is not set; it is required in production.");
    throw new Error("PUBLIC_BASE_URL must be set in production");
  }
  return "http://localhost:3000";
}

/** baseUrl(), or undefined when it is not configured: pages then use window.location.origin. */
export function publicOrigin(): string | undefined {
  try {
    return baseUrl();
  } catch {
    return undefined;
  }
}
