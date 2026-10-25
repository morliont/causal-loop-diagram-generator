import { Redis } from "@upstash/redis";
import { afterAll, describe } from "vitest";
import { createRedisRepo } from "./redisRepo";
import { describeRepo } from "./repoContract";

const url = process.env.UPSTASH_TEST_URL;
const token = process.env.UPSTASH_TEST_TOKEN;

// Runs only against a real Upstash database (the preview one), never production:
//   UPSTASH_TEST_URL=... UPSTASH_TEST_TOKEN=... pnpm vitest run src/shared/redisRepo.test.ts
// Each repo gets its own key prefix, so tests do not see each other's records and the
// record cap is counted within the prefix. The prefixes are deleted afterwards.
describe.skipIf(!url || !token)("redis repo", () => {
  const redis = new Redis({ url: url ?? "", token: token ?? "" });
  const runId = crypto.randomUUID();
  const prefixes: string[] = [];

  afterAll(async () => {
    for (const prefix of prefixes) {
      let cursor = "0";
      do {
        const [next, keys] = await redis.scan(cursor, { match: `${prefix}*`, count: 1000 });
        if (keys.length > 0) await redis.del(...keys);
        cursor = next;
      } while (cursor !== "0");
    }
  });

  describeRepo("contract", (opts) => {
    const prefix = `test:${runId}:${prefixes.length}:`;
    prefixes.push(prefix);
    return createRedisRepo(redis, { maxRecords: opts?.maxRecords ?? 20_000, prefix });
  });
});
