import Fastify from "fastify";
import { Redis } from "ioredis";
import type { LoggerOptions } from "pino";
import type { Queue } from "bullmq";
import { closeDb, pingPostgres } from "@mrd/db";
import {
  IMPLEMENTATION_PHASE,
  getAppConfig,
  toUtcIso,
} from "@mrd/shared";
import { CONTRACT_SCHEMA_VERSION } from "@mrd/schemas";
import { registerJsonBodyParser } from "./json-body.js";
import { registerV1Routes } from "./routes.js";
import {
  toPublicKillSwitches,
  type PublicKillSwitches,
} from "./kill-switches.js";

export type HealthStatus = "ok" | "degraded" | "error";

export type HealthReport = {
  status: HealthStatus;
  implementation_phase: number;
  schema_version: string;
  as_of_utc: string;
  kill_switches: PublicKillSwitches;
  checks: {
    postgres: {
      ok: boolean;
      extensions: string[];
      hypertables: string[];
      applied_migrations: string[];
      error: string | null;
    };
    redis: {
      ok: boolean;
      error: string | null;
    };
  };
};

async function pingRedis(
  redisUrl: string,
): Promise<{ ok: boolean; error: string | null }> {
  const redis = new Redis(redisUrl, {
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
    lazyConnect: true,
    enableOfflineQueue: false,
  });
  try {
    await redis.connect();
    const pong = await redis.ping();
    return {
      ok: pong === "PONG",
      error: pong === "PONG" ? null : `Unexpected PING: ${pong}`,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Unknown redis error",
    };
  } finally {
    redis.disconnect();
  }
}

export async function buildHealthReport(
  config = getAppConfig(),
): Promise<HealthReport> {
  const postgres = await pingPostgres(config.databaseUrl);
  const redis = await pingRedis(config.redisUrl);
  const migrated = postgres.appliedMigrations.length > 0;
  const extensionsOk =
    postgres.extensions.includes("timescaledb") &&
    postgres.extensions.includes("vector");
  let status: HealthStatus = "ok";
  if (!postgres.ok || !redis.ok) {
    status = "error";
  } else if (!migrated || !extensionsOk) {
    status = "degraded";
  }
  return {
    status,
    implementation_phase: IMPLEMENTATION_PHASE,
    schema_version: CONTRACT_SCHEMA_VERSION,
    as_of_utc: toUtcIso(new Date()),
    kill_switches: toPublicKillSwitches(config.killSwitches),
    checks: {
      postgres: {
        ok: postgres.ok,
        extensions: postgres.extensions,
        hypertables: postgres.hypertables,
        applied_migrations: postgres.appliedMigrations,
        error: postgres.error,
      },
      redis,
    },
  };
}

export type QueueFactory = (name: string, redis: Redis) => Pick<Queue, "add" | "close" | "getJobCounts">;

export async function buildApp(
  config = getAppConfig(),
  queueFactory?: QueueFactory,
) {
  const logger: LoggerOptions = {
    level: config.logLevel,
    redact: {
      paths: [
        "req.headers.authorization",
        "password",
        "apiKey",
        "api_key",
        "DATABASE_URL",
      ],
      censor: "[redacted]",
    },
  };
  const app = Fastify({ logger });
  registerJsonBodyParser(app);

  app.get("/health/live", async () => ({
    status: "ok",
    implementation_phase: IMPLEMENTATION_PHASE,
    as_of_utc: toUtcIso(new Date()),
  }));

  app.get("/health", async (_request, reply) => {
    const report = await buildHealthReport(config);
    const code = report.status === "error" ? 503 : 200;
    return reply.code(code).send(report);
  });

  app.get("/health/ready", async (_request, reply) => {
    const report = await buildHealthReport(config);
    const ready = report.status !== "error";
    return reply.code(ready ? 200 : 503).send(report);
  });

  await registerV1Routes(app, config, queueFactory);

  app.addHook("onClose", async () => {
    await closeDb();
  });

  return app;
}
