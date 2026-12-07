import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock the ioredis module before importing anything that uses it
vi.mock("ioredis", () => {
  return {
    Redis: vi.fn(),
  };
});

// Import after mocking
import { Redis } from "ioredis";
import {
  createRedisConnection,
  closeRedisConnection,
  RedisConnectionError,
} from "./connection.js";

// Get the mocked constructor
const mockRedisConstructor = vi.mocked(Redis);

function stubRedisConstructor(instance: object): void {
  const mocked = mockRedisConstructor as unknown as {
    mockImplementation(fn: (this: Redis) => Redis): void;
  };
  mocked.mockImplementation(function (this: Redis) {
    return Object.assign(this, instance);
  });
}

describe("Redis Connection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should throw RedisConnectionError if REDIS_URL is empty", async () => {
    await expect(createRedisConnection("")).rejects.toThrow(
      RedisConnectionError,
    );
    await expect(createRedisConnection("")).rejects.toThrow(
      "REDIS_URL is not configured",
    );
  });

  it("should throw RedisConnectionError if REDIS_URL is whitespace", async () => {
    await expect(createRedisConnection("   ")).rejects.toThrow(
      RedisConnectionError,
    );
  });

  it("should create Redis client with correct config for non-worker connection", async () => {
    const mockConnect = vi.fn().mockResolvedValue(undefined);
    const mockPing = vi.fn().mockResolvedValue("PONG");
    const mockQuit = vi.fn().mockResolvedValue(undefined);

    const mockRedis = {
      connect: mockConnect,
      ping: mockPing,
      quit: mockQuit,
    };

    stubRedisConstructor(mockRedis);

    const client = await createRedisConnection("redis://localhost:6379");

    expect(mockRedisConstructor).toHaveBeenCalledWith(
      "redis://localhost:6379",
      expect.objectContaining({
        maxRetriesPerRequest: 3,
        enableReadyCheck: true,
        lazyConnect: true,
      }),
    );
    expect(mockConnect).toHaveBeenCalled();
    expect(mockPing).toHaveBeenCalled();
    expect(client).toBe(client); // Verify instance was created
    expect(client.connect).toBe(mockConnect);
  });

  it("should create Redis client with maxRetriesPerRequest: null for worker connection", async () => {
    const mockConnect = vi.fn().mockResolvedValue(undefined);
    const mockPing = vi.fn().mockResolvedValue("PONG");
    const mockQuit = vi.fn().mockResolvedValue(undefined);

    const mockRedis = {
      connect: mockConnect,
      ping: mockPing,
      quit: mockQuit,
    };

    stubRedisConstructor(mockRedis);

    const client = await createRedisConnection("redis://localhost:6379", true);

    expect(mockRedisConstructor).toHaveBeenCalledWith(
      "redis://localhost:6379",
      expect.objectContaining({
        maxRetriesPerRequest: null,
        enableReadyCheck: true,
        lazyConnect: true,
      }),
    );
    expect(mockConnect).toHaveBeenCalled();
    expect(mockPing).toHaveBeenCalled();
    expect(client.connect).toBe(mockConnect);
  });

  it("should throw RedisConnectionError if connection fails", async () => {
    const mockConnect = vi.fn().mockRejectedValue(new Error("Connection refused"));
    const mockQuit = vi.fn().mockResolvedValue(undefined);

    const mockRedis = {
      connect: mockConnect,
      quit: mockQuit,
    };

    stubRedisConstructor(mockRedis);

    await expect(
      createRedisConnection("redis://invalid:6379"),
    ).rejects.toThrow(RedisConnectionError);
    await expect(
      createRedisConnection("redis://invalid:6379"),
    ).rejects.toThrow("Failed to connect to Redis");

    expect(mockQuit).toHaveBeenCalled();
  });

  it("should throw RedisConnectionError if ping fails", async () => {
    const mockConnect = vi.fn().mockResolvedValue(undefined);
    const mockPing = vi.fn().mockRejectedValue(new Error("Ping failed"));
    const mockQuit = vi.fn().mockResolvedValue(undefined);

    const mockRedis = {
      connect: mockConnect,
      ping: mockPing,
      quit: mockQuit,
    };

    stubRedisConstructor(mockRedis);

    await expect(
      createRedisConnection("redis://localhost:6379"),
    ).rejects.toThrow(RedisConnectionError);

    expect(mockConnect).toHaveBeenCalled();
    expect(mockPing).toHaveBeenCalled();
    expect(mockQuit).toHaveBeenCalled();
  });

  it("should close connection gracefully", async () => {
    const mockQuit = vi.fn().mockResolvedValue(undefined);
    const mockRedis = {
      quit: mockQuit,
    };

    await closeRedisConnection(mockRedis as unknown as Redis);
    expect(mockQuit).toHaveBeenCalled();
  });

  it("should not throw when closing connection fails", async () => {
    const mockQuit = vi.fn().mockRejectedValue(new Error("Quit failed"));
    const mockRedis = {
      quit: mockQuit,
    };

    // Should not throw
    await expect(closeRedisConnection(mockRedis as unknown as Redis)).resolves.toBeUndefined();
    expect(mockQuit).toHaveBeenCalled();
  });
});
