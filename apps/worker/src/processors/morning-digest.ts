/**
 * Weekday morning digest. Writes the dashboard cache and does not send mail.
 */

import type { MorningDigestBody } from "@mrd/schemas";
import { morningDigestBodySchema } from "@mrd/schemas";
import { MORNING_DIGEST_CACHE_KEY, MORNING_DIGEST_CACHE_TTL_SECONDS } from "@mrd/scoring";
import { getAppConfig } from "@mrd/shared";
import { buildMorningDigest } from "../digest/build.js";
import { morningDigestJobSchema } from "../queues/payloads.js";
import { closeRedisConnection, createRedisConnection } from "../redis/connection.js";

export type MorningDigestResult = {
  delivery: "dashboard_only";
  emailed: false;
  session_date_et: string;
  long_count: number;
  short_count: number;
};

export type MorningDigestCacheWriter = (body: MorningDigestBody) => Promise<void>;

async function writeMorningDigestCache(body: MorningDigestBody): Promise<void> {
  const redis = await createRedisConnection(getAppConfig().redisUrl);
  try {
    const payload = JSON.stringify(morningDigestBodySchema.parse(body));
    const result = await redis.set(
      MORNING_DIGEST_CACHE_KEY,
      payload,
      "EX",
      MORNING_DIGEST_CACHE_TTL_SECONDS,
    );
    if (result !== "OK") {
      throw new Error(`Morning digest cache write returned ${String(result)}`);
    }
  } finally {
    await closeRedisConnection(redis);
  }
}

export async function processMorningDigest(
  job: { data: unknown },
  writer?: MorningDigestCacheWriter | string,
): Promise<MorningDigestResult> {
  morningDigestJobSchema.parse(job.data);
  const body = morningDigestBodySchema.parse(await buildMorningDigest(new Date()));
  const write = typeof writer === "function" ? writer : writeMorningDigestCache;
  await write(body);
  console.log(
    `[morning-digest] cached dashboard digest for ${body.session_date_et}; no email sent`,
  );
  return {
    delivery: "dashboard_only",
    emailed: false,
    session_date_et: body.session_date_et,
    long_count: body.longs.length,
    short_count: body.shorts.length,
  };
}
