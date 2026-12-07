/**
 * GET /v1/digest. Reads a cached dashboard digest, rebuilds it when the
 * session changed, and never sends mail.
 */

import { Redis } from "ioredis";
import { morningDigestBodySchema, morningDigestResponseSchema, type MorningDigestBody, type MorningDigestResponse } from "@mrd/schemas";
import { MORNING_DIGEST_CACHE_KEY, MORNING_DIGEST_CACHE_TTL_SECONDS } from "@mrd/scoring";
import { lastTradingDateET } from "@mrd/shared";
import { chooseDigestDelivery, freshCachedDigest } from "./digest-policy.js";

export type DigestCacheDeps = {
  now?: Date;
  readCache: (key: string) => Promise<string | null>;
  writeCache: (key: string, value: string, ttlSeconds: number) => Promise<void>;
  build: (asOf: Date) => Promise<MorningDigestBody>;
};

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

async function readCachedBody(readCache: DigestCacheDeps["readCache"]): Promise<{
  cached: MorningDigestBody | null;
  readFailed: boolean;
  readError: string | null;
}> {
  try {
    const raw = await readCache(MORNING_DIGEST_CACHE_KEY);
    if (raw === null) {
      return { cached: null, readFailed: false, readError: null };
    }
    let json: unknown = null;
    try {
      json = JSON.parse(raw);
    } catch (error) {
      console.error("[digest] cached morning digest is not JSON", error);
    }
    if (json === null) {
      return { cached: null, readFailed: false, readError: null };
    }
    const parsed = morningDigestBodySchema.safeParse(json);
    if (!parsed.success) {
      console.error("[digest] cached morning digest failed validation", parsed.error.message);
      return { cached: null, readFailed: false, readError: null };
    }
    return { cached: parsed.data, readFailed: false, readError: null };
  } catch (error) {
    console.error("[digest] morning digest cache read failed", error);
    return {
      cached: null,
      readFailed: true,
      readError: errorMessage(error, "Morning digest cache read failed"),
    };
  }
}

export async function getMorningDigest(deps: DigestCacheDeps): Promise<MorningDigestResponse> {
  const asOf = deps.now ?? new Date();
  const sessionDateEt = lastTradingDateET(asOf);
  const { cached, readFailed, readError } = await readCachedBody(deps.readCache);
  const fresh = readFailed ? null : freshCachedDigest(cached, sessionDateEt);
  if (fresh) {
    return morningDigestResponseSchema.parse({
      ...fresh,
      cache_status: "hit",
      stale: false,
      cache_error: null,
    });
  }

  let built: MorningDigestBody | null = null;
  let buildError: string | null = null;
  try {
    built = morningDigestBodySchema.parse(await deps.build(asOf));
  } catch (error) {
    buildError = errorMessage(error, "Morning digest could not be built");
    console.error("[digest] morning digest build failed", error);
  }

  let writeError: string | null = readFailed ? readError : null;
  if (built !== null && !readFailed) {
    try {
      await deps.writeCache(MORNING_DIGEST_CACHE_KEY, JSON.stringify(built), MORNING_DIGEST_CACHE_TTL_SECONDS);
    } catch (error) {
      writeError = errorMessage(error, "Morning digest cache write failed");
      console.error("[digest] morning digest cache write failed", error);
    }
  }

  const choice = chooseDigestDelivery({
    built,
    cached,
    sessionDateEt,
    readFailed,
    writeError,
    buildError,
  });
  if (choice.kind === "fail") {
    throw new Error(choice.message);
  }
  return morningDigestResponseSchema.parse({
    ...choice.body,
    ...choice.delivery,
  });
}

async function withDigestRedis<T>(redisUrl: string, run: (redis: Redis) => Promise<T>): Promise<T> {
  const redis = new Redis(redisUrl, {
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
    enableOfflineQueue: false,
    lazyConnect: true,
  });
  try {
    await redis.connect();
    return await run(redis);
  } finally {
    redis.disconnect();
  }
}

export function readDigestCache(redisUrl: string, key: string): Promise<string | null> {
  return withDigestRedis(redisUrl, (redis) => redis.get(key));
}

export async function writeDigestCache(
  redisUrl: string,
  key: string,
  value: string,
  ttlSeconds: number,
): Promise<void> {
  await withDigestRedis(redisUrl, async (redis) => {
    const result = await redis.set(key, value, "EX", ttlSeconds);
    if (result !== "OK") {
      throw new Error(`Morning digest cache write returned ${String(result)}`);
    }
  });
}
