import { Redis } from "ioredis";

export class RedisConnectionError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    this.name = "RedisConnectionError";
  }
}

/**
 * Create and validate a Redis connection.
 * Throws RedisConnectionError if Redis is not reachable or not configured.
 * @param redisUrl - Redis connection URL from environment
 * @param forWorker - If true, configures for BullMQ Worker (blocking operations, maxRetriesPerRequest: null)
 * @returns Connected Redis client
 */
export async function createRedisConnection(
  redisUrl: string,
  forWorker = false,
): Promise<Redis> {
  if (!redisUrl || redisUrl.trim() === "") {
    throw new RedisConnectionError(
      "REDIS_URL is not configured. Set REDIS_URL in environment to use BullMQ workers.",
    );
  }

  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: forWorker ? null : 3,
    enableReadyCheck: true,
    lazyConnect: true,
  });

  try {
    await client.connect();
    await client.ping();
    return client;
  } catch (error) {
    await client.quit().catch(() => {
      // Ignore quit errors if connection failed
    });
    throw new RedisConnectionError(
      `Failed to connect to Redis at ${redisUrl}. Ensure Redis is running and accessible.`,
      error,
    );
  }
}

/**
 * Close a Redis connection gracefully.
 * @param client - Redis client to close
 */
export async function closeRedisConnection(client: Redis): Promise<void> {
  try {
    await client.quit();
  } catch (error) {
    // Log error but don't throw - this is a cleanup operation
    console.error("Error closing Redis connection:", error);
  }
}
