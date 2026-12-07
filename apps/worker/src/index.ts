import { getAppConfig } from "@mrd/shared";
import {
  createRedisConnection,
  closeRedisConnection,
} from "./redis/connection.js";
import { registerWorkers } from "./workers.js";
import { registerSchedules } from "./schedules.js";

/**
 * Main worker entry point.
 * Connects to Redis, registers all BullMQ workers, and handles graceful shutdown.
 */
async function main(): Promise<void> {
  console.log("Market Research Desk - BullMQ Workers");
  console.log("=====================================");
  console.log("Phase 4: Research-only, paper-trading-only posture");
  console.log("No trade execution. No external alert delivery.");
  console.log();

  // Load configuration
  const config = getAppConfig();

  // Verify kill switches
  console.log("Kill switches:", {
    researchOnly: config.killSwitches.researchOnly,
    paperTradingOnly: config.killSwitches.paperTradingOnly,
    killSwitchAlerts: config.killSwitches.killSwitchAlerts,
    killSwitchExecution: config.killSwitches.killSwitchExecution,
  });

  if (!config.killSwitches.researchOnly) {
    console.warn(
      "WARNING: RESEARCH_ONLY is false - this is not recommended for Phase 4",
    );
  }

  // Connect to Redis
  console.log(`Connecting to Redis at ${config.redisUrl}...`);
  const redis = await createRedisConnection(config.redisUrl, true);
  console.log("Redis connection established");

  // Register workers
  console.log("Registering workers...");
  const { workers, shutdown: shutdownWorkers } = registerWorkers(redis);
  console.log(`Registered ${workers.length} workers`);

  // Register schedules
  console.log("Registering schedules...");
  const { shutdown: shutdownSchedules } = await registerSchedules(
    redis,
    config.scheduledJobs,
  );

  // Graceful shutdown handlers
  const handleShutdown = async (signal: string): Promise<void> => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    await shutdownSchedules();
    await shutdownWorkers();
    await closeRedisConnection(redis);
    process.exit(0);
  };

  process.on("SIGTERM", () => handleShutdown("SIGTERM"));
  process.on("SIGINT", () => handleShutdown("SIGINT"));

  console.log("Workers started and ready to process jobs");
}

// Start the worker process
main().catch((error) => {
  console.error("Fatal error starting workers:", error);
  process.exit(1);
});

export const PACKAGE_NAME = "@mrd/worker" as const;
export const APP_KIND = "worker" as const;
