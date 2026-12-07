import type { FastifyInstance, FastifyReply } from "fastify";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { z } from "zod";
import {
  addWatchlistSymbol,
  getAlertById,
  getLatestDisplayResearchRun,
  getLatestResearchRun,
  getResearchRunById,
  insertResearchRun,
  listAlerts,
  listCandidateReports,
  listResearchRuns,
  listSourceDocuments,
  listTradePlans,
  listUniverseMembersForRun,
  listWatchlist,
  listWatchlistCatalystAlerts,
  removeWatchlistSymbol,
} from "@mrd/db";
import { MockMarketDataProvider, fixtureDailyBarRange, getProviderStatus } from "@mrd/providers";
import {
  candidateListResponseSchema,
  createResearchRunRequestSchema,
  createResearchRunResponseSchema,
  latestResearchRunResponseSchema,
  latestResearchRunWithCandidatesResponseSchema,
  pickPerformanceListResponseSchema,
  queuesStatusResponseSchema,
  researchRunListResponseSchema,
  researchRunUniverseResponseSchema,
  sourceDocumentListResponseSchema,
  tradePlanListResponseSchema,
  triggerAnalysisRequestSchema,
  triggerJobResponseSchema,
  triggerSectorScoutRequestSchema,
  triggerSectorScoutResponseSchema,
  triggerVerifyCatalystRequestSchema,
  watchlistCatalystAlertListResponseSchema,
  watchlistListResponseSchema,
  watchlistMutationResponseSchema,
  watchlistSymbolInputSchema,
} from "@mrd/schemas";
import type { AppConfig } from "@mrd/shared";
import { toUtcIso } from "@mrd/shared";
import {
  mapCandidateReport,
  mapResearchRun,
  mapSourceDocument,
  mapTradePlan,
  mapUniverseMember,
} from "./mappers.js";
import { parseOptionalJsonBody } from "./json-body.js";
import { listPastPicks } from "./picks.js";
import { parseWatchlistSymbol } from "./watchlist.js";
import {
  getPaperPerformance,
  getSetupPicks,
  getSetupScorecard,
  performanceQuerySchema,
  setupListQuerySchema,
  setupPicksQuerySchema,
} from "./analytics.js";
import { buildMorningDigest } from "./digest-build.js";
import { getMorningDigest, readDigestCache, writeDigestCache } from "./digest.js";

const listQuerySchema = z.object({
  limit: z
    .string()
    .optional()
    .transform((value) => (value === undefined ? 20 : Number.parseInt(value, 10)))
    .pipe(z.number().int().min(1).max(100)),
});

const candidateQuerySchema = listQuerySchema.extend({
  run_id: z.string().uuid().optional(),
});

function sendError(reply: FastifyReply, status: number, code: string, message: string) {
  return reply.code(status).send({ error: { code, message } });
}

import type { QueueFactory } from "./app.js";

export async function registerV1Routes(
  app: FastifyInstance,
  config: AppConfig,
  queueFactory?: QueueFactory,
): Promise<void> {
  // Default to real BullMQ Queue if no factory provided
  const createQueue: QueueFactory = queueFactory ?? ((name, redis) =>
    new Queue(name, {
      connection: redis,
      // Job attempts live on the Queue. Worker defaultJobOptions is ignored.
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 2000 },
      },
    }));
  app.get("/v1/providers/status", async () => getProviderStatus());

  app.get("/v1/picks", async (request, reply) => {
    const query = listQuerySchema.safeParse(request.query);
    if (!query.success) {
      return sendError(reply, 400, "INVALID_QUERY", query.error.message);
    }
    return pickPerformanceListResponseSchema.parse(
      await listPastPicks(query.data.limit),
    );
  });

  app.get("/v1/digest", async (_request, reply) => {
    try {
      return await getMorningDigest({
        readCache: (key) => readDigestCache(config.redisUrl, key),
        writeCache: (key, value, ttlSeconds) => writeDigestCache(config.redisUrl, key, value, ttlSeconds),
        build: (asOf) => buildMorningDigest(asOf),
      });
    } catch (error) {
      return sendError(
        reply,
        503,
        "DIGEST_UNAVAILABLE",
        error instanceof Error ? error.message : "Morning digest could not be built",
      );
    }
  });

  app.get("/v1/research-runs", async (request, reply) => {
    const query = listQuerySchema.safeParse(request.query);
    if (!query.success) {
      return sendError(reply, 400, "INVALID_QUERY", query.error.message);
    }
    const rows = await listResearchRuns(query.data.limit);
    return researchRunListResponseSchema.parse({
      items: rows.map(mapResearchRun),
    });
  });

  app.get("/v1/research-runs/latest", async () => {
    const row = await getLatestResearchRun();
    return latestResearchRunResponseSchema.parse({
      run: row ? mapResearchRun(row) : null,
    });
  });

  app.get("/v1/research-runs/latest-with-candidates", async () => {
    const row = await getLatestDisplayResearchRun();
    if (row === null) {
      return latestResearchRunWithCandidatesResponseSchema.parse({
        run: null,
        items: [],
      });
    }
    const candidates = await listCandidateReports(row.id);
    return latestResearchRunWithCandidatesResponseSchema.parse({
      run: mapResearchRun(row),
      items: candidates.map(mapCandidateReport),
    });
  });

  app.post("/v1/research-runs", async (request, reply) => {
    const body = createResearchRunRequestSchema.safeParse(request.body);
    if (!body.success) {
      return sendError(reply, 400, "INVALID_REQUEST", body.error.message);
    }

    const sessionWindow = body.data.session_window;
    const sector = body.data.sector ?? "Information Technology";
    const run = await insertResearchRun({
      sector,
      ...(sessionWindow !== undefined ? { sessionWindow } : {}),
    });

    // Populate universe members for the sector
    const { populateUniverseForRun } = await import("@mrd/db");
    await populateUniverseForRun(run.id, sector);

    return createResearchRunResponseSchema.parse(mapResearchRun(run));
  });

  app.get("/v1/sources", async (request, reply) => {
    const query = listQuerySchema.safeParse(request.query);
    if (!query.success) {
      return sendError(reply, 400, "INVALID_QUERY", query.error.message);
    }
    const rows = await listSourceDocuments(query.data.limit);
    return sourceDocumentListResponseSchema.parse({
      items: rows.map(mapSourceDocument),
    });
  });

  app.get("/v1/candidates", async (request, reply) => {
    const query = candidateQuerySchema.safeParse(request.query);
    if (!query.success) {
      return sendError(reply, 400, "INVALID_QUERY", query.error.message);
    }
    const run =
      query.data.run_id === undefined
        ? await getLatestResearchRun()
        : await getResearchRunById(query.data.run_id);
    if (run === null) {
      return candidateListResponseSchema.parse({ items: [], run_id: null });
    }
    const rows = await listCandidateReports(run.id);
    return candidateListResponseSchema.parse({
      run_id: run.id,
      items: rows.map(mapCandidateReport),
    });
  });

  app.get("/v1/dev/fixtures/market", async (_request, reply) => {
    if (!config.enableDevFixtures) {
      return sendError(
        reply,
        404,
        "FIXTURES_DISABLED",
        "Development fixtures are disabled. Set ENABLE_DEV_FIXTURES=true for labeled mock data only.",
      );
    }
    const provider = new MockMarketDataProvider();
    const assets = await provider.getAssets();
    const range = fixtureDailyBarRange();
    const bars = await provider.getBars(
      ["FIX1", "FIX2"],
      "1Day",
      range.startUtc,
      range.endUtc,
    );
    return {
      disclaimer: assets.data_quality_flags,
      is_live: false,
      assets: assets.items,
      bars: bars.items,
    };
  });

  // Queue status endpoint
  app.get("/v1/queue-status", async (_request, reply) => {
    const QUEUE_NAMES = [
      "ingest-market-data",
      "ingest-sec-filings",
      "ingest-news",
      "research-macro",
      "research-sector-scout",
      "research-verify-catalyst",
      "research-fundamental",
      "research-technical",
      "research-risk",
      "research-orchestrator",
      "evaluate-post-trade",
      "notify-alerts",
    ];

    const redis = new Redis(config.redisUrl, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: true,
    });

    try {
      await redis.connect();
      const queueStatuses = await Promise.all(
        QUEUE_NAMES.map(async (queueName) => {
          const queue = createQueue(queueName, redis);
          const counts = await queue.getJobCounts("waiting", "active", "completed", "failed");
          await queue.close();
          return {
            queue_name: queueName,
            waiting: counts.waiting || 0,
            active: counts.active || 0,
            completed: counts.completed || 0,
            failed: counts.failed || 0,
          };
        }),
      );

      return queuesStatusResponseSchema.parse({
        queues: queueStatuses,
        timestamp: toUtcIso(new Date()),
      });
    } catch (error) {
      return sendError(
        reply,
        503,
        "QUEUE_STATUS_ERROR",
        error instanceof Error ? error.message : "Failed to retrieve queue status",
      );
    } finally {
      await redis.quit();
    }
  });

  // Trigger sector scout job
  app.post("/v1/research-runs/:id/sector-scout", async (request, reply) => {
    const runId = z.string().uuid().safeParse((request.params as { id: string }).id);
    if (!runId.success) {
      return sendError(reply, 400, "INVALID_RUN_ID", "Research run ID must be a valid UUID");
    }

    const body = triggerSectorScoutRequestSchema.safeParse(request.body);
    if (!body.success) {
      return sendError(reply, 400, "INVALID_REQUEST", body.error.message);
    }

    // Verify run exists
    const run = await getResearchRunById(runId.data);
    if (!run) {
      return sendError(reply, 404, "RUN_NOT_FOUND", `Research run ${runId.data} not found`);
    }

    const redis = new Redis(config.redisUrl, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: true,
    });

    try {
      await redis.connect();
      const queue = createQueue("research-sector-scout", redis);
      
      const job = await queue.add(
        `sector-scout-${runId.data}-${body.data.sector}`,
        {
          jobId: `sector-scout-${runId.data}-${body.data.sector}-${Date.now()}`,
          enqueuedAt: Date.now(),
          researchRunId: runId.data,
          sector: body.data.sector,
          direction: body.data.direction,
          maxCandidates: body.data.max_candidates,
        },
      );

      await queue.close();

      return triggerSectorScoutResponseSchema.parse({
        job_id: job.id || `sector-scout-${runId.data}-${body.data.sector}-${Date.now()}`,
        queue_name: "research-sector-scout",
        enqueued_at: Date.now(),
      });
    } catch (error) {
      return sendError(
        reply,
        503,
        "ENQUEUE_ERROR",
        error instanceof Error ? error.message : "Failed to enqueue sector scout job",
      );
    } finally {
      await redis.quit();
    }
  });

  // List sector scout results for a run
  app.get("/v1/research-runs/:id/sector-scout", async (request, reply) => {
    const runId = z.string().uuid().safeParse((request.params as { id: string }).id);
    if (!runId.success) {
      return sendError(reply, 400, "INVALID_RUN_ID", "Research run ID must be a valid UUID");
    }

    // Verify run exists
    const run = await getResearchRunById(runId.data);
    if (!run) {
      return sendError(reply, 404, "RUN_NOT_FOUND", `Research run ${runId.data} not found`);
    }

    // Get candidate reports for this run (these are the scout outputs)
    const rows = await listCandidateReports(runId.data);
    return candidateListResponseSchema.parse({
      run_id: runId.data,
      items: rows.map(mapCandidateReport),
    });
  });

  // Read-only: every universe member stored for a run (eligible + excluded).
  // Powers the Today "Stocks researched" list. stored=false means no rows were
  // persisted for this run; the UI must not invent a scanned list.
  app.get("/v1/research-runs/:id/universe", async (request, reply) => {
    const runId = z.string().uuid().safeParse((request.params as { id: string }).id);
    if (!runId.success) {
      return sendError(reply, 400, "INVALID_RUN_ID", "Research run ID must be a valid UUID");
    }

    const run = await getResearchRunById(runId.data);
    if (!run) {
      return sendError(reply, 404, "RUN_NOT_FOUND", `Research run ${runId.data} not found`);
    }

    const rows = await listUniverseMembersForRun(runId.data);
    const items = rows.flatMap((row) => {
      const item = mapUniverseMember(row);
      return item ? [item] : [];
    });
    return researchRunUniverseResponseSchema.parse({
      run_id: runId.data,
      run_sector: run.sector ?? null,
      stored: items.length > 0,
      items,
    });
  });

  // Phase 6: Trigger catalyst verification
  app.post("/v1/research-runs/:id/verify-catalyst", async (request, reply) => {
    const runId = z.string().uuid().safeParse((request.params as { id: string }).id);
    if (!runId.success) {
      return sendError(reply, 400, "INVALID_RUN_ID", "Research run ID must be a valid UUID");
    }

    const body = parseOptionalJsonBody(triggerVerifyCatalystRequestSchema, request.body);
    if (!body.success) {
      return sendError(reply, 400, "INVALID_REQUEST", body.error.message);
    }

    const run = await getResearchRunById(runId.data);
    if (!run) {
      return sendError(reply, 404, "RUN_NOT_FOUND", `Research run ${runId.data} not found`);
    }

    const redis = new Redis(config.redisUrl, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: true,
    });

    try {
      await redis.connect();
      const queue = createQueue("research-verify-catalyst", redis);

      let candidates = await listCandidateReports(runId.data);
      if (body.data.candidate_ids && body.data.candidate_ids.length > 0) {
        candidates = candidates.filter((c) =>
          body.data.candidate_ids!.includes(c.id),
        );
      }

      const jobIds: string[] = [];
      for (const candidate of candidates) {
        const job = await queue.add(`verify-catalyst-${candidate.id}`, {
          jobId: `verify-catalyst-${candidate.id}-${Date.now()}`,
          enqueuedAt: Date.now(),
          researchRunId: runId.data,
          candidateId: candidate.id,
          ticker: candidate.ticker,
          catalystDescription: "Catalyst from scout output",
        });
        if (job.id) jobIds.push(job.id);
      }

      await queue.close();

      return triggerJobResponseSchema.parse({
        job_ids: jobIds,
        queue_name: "research-verify-catalyst",
        enqueued_at: Date.now(),
      });
    } catch (error) {
      return sendError(
        reply,
        503,
        "ENQUEUE_ERROR",
        error instanceof Error ? error.message : "Failed to enqueue catalyst verification jobs",
      );
    } finally {
      await redis.quit();
    }
  });

  // Phase 6: Get catalyst verification results
  app.get("/v1/research-runs/:id/verify-catalyst", async (request, reply) => {
    const runId = z.string().uuid().safeParse((request.params as { id: string }).id);
    if (!runId.success) {
      return sendError(reply, 400, "INVALID_RUN_ID", "Research run ID must be a valid UUID");
    }

    const run = await getResearchRunById(runId.data);
    if (!run) {
      return sendError(reply, 404, "RUN_NOT_FOUND", `Research run ${runId.data} not found`);
    }

    const rows = await listCandidateReports(runId.data);
    return candidateListResponseSchema.parse({
      run_id: runId.data,
      items: rows.map(mapCandidateReport),
    });
  });

  // Phase 6: Trigger fundamental analysis
  app.post("/v1/research-runs/:id/fundamental", async (request, reply) => {
    const runId = z.string().uuid().safeParse((request.params as { id: string }).id);
    if (!runId.success) {
      return sendError(reply, 400, "INVALID_RUN_ID", "Research run ID must be a valid UUID");
    }

    const body = parseOptionalJsonBody(triggerAnalysisRequestSchema, request.body);
    if (!body.success) {
      return sendError(reply, 400, "INVALID_REQUEST", body.error.message);
    }

    const run = await getResearchRunById(runId.data);
    if (!run) {
      return sendError(reply, 404, "RUN_NOT_FOUND", `Research run ${runId.data} not found`);
    }

    const redis = new Redis(config.redisUrl, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: true,
    });

    try {
      await redis.connect();
      const queue = createQueue("research-fundamental", redis);

      let candidates = await listCandidateReports(runId.data);
      if (body.data.candidate_ids && body.data.candidate_ids.length > 0) {
        candidates = candidates.filter((c) =>
          body.data.candidate_ids!.includes(c.id),
        );
      }

      const jobIds: string[] = [];
      for (const candidate of candidates) {
        const job = await queue.add(`fundamental-${candidate.id}`, {
          jobId: `fundamental-${candidate.id}-${Date.now()}`,
          enqueuedAt: Date.now(),
          researchRunId: runId.data,
          candidateId: candidate.id,
          ticker: candidate.ticker,
        });
        if (job.id) jobIds.push(job.id);
      }

      await queue.close();

      return triggerJobResponseSchema.parse({
        job_ids: jobIds,
        queue_name: "research-fundamental",
        enqueued_at: Date.now(),
      });
    } catch (error) {
      return sendError(
        reply,
        503,
        "ENQUEUE_ERROR",
        error instanceof Error ? error.message : "Failed to enqueue fundamental analysis jobs",
      );
    } finally {
      await redis.quit();
    }
  });

  // Phase 6: Get fundamental analysis results
  app.get("/v1/research-runs/:id/fundamental", async (request, reply) => {
    const runId = z.string().uuid().safeParse((request.params as { id: string }).id);
    if (!runId.success) {
      return sendError(reply, 400, "INVALID_RUN_ID", "Research run ID must be a valid UUID");
    }

    const run = await getResearchRunById(runId.data);
    if (!run) {
      return sendError(reply, 404, "RUN_NOT_FOUND", `Research run ${runId.data} not found`);
    }

    const rows = await listCandidateReports(runId.data);
    return candidateListResponseSchema.parse({
      run_id: runId.data,
      items: rows.map(mapCandidateReport),
    });
  });

  // Phase 6: Trigger technical analysis
  app.post("/v1/research-runs/:id/technical", async (request, reply) => {
    const runId = z.string().uuid().safeParse((request.params as { id: string }).id);
    if (!runId.success) {
      return sendError(reply, 400, "INVALID_RUN_ID", "Research run ID must be a valid UUID");
    }

    const body = parseOptionalJsonBody(triggerAnalysisRequestSchema, request.body);
    if (!body.success) {
      return sendError(reply, 400, "INVALID_REQUEST", body.error.message);
    }

    const run = await getResearchRunById(runId.data);
    if (!run) {
      return sendError(reply, 404, "RUN_NOT_FOUND", `Research run ${runId.data} not found`);
    }

    const redis = new Redis(config.redisUrl, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: true,
    });

    try {
      await redis.connect();
      const queue = createQueue("research-technical", redis);

      let candidates = await listCandidateReports(runId.data);
      if (body.data.candidate_ids && body.data.candidate_ids.length > 0) {
        candidates = candidates.filter((c) =>
          body.data.candidate_ids!.includes(c.id),
        );
      }

      const jobIds: string[] = [];
      for (const candidate of candidates) {
        const job = await queue.add(`technical-${candidate.id}`, {
          jobId: `technical-${candidate.id}-${Date.now()}`,
          enqueuedAt: Date.now(),
          researchRunId: runId.data,
          candidateId: candidate.id,
          ticker: candidate.ticker,
        });
        if (job.id) jobIds.push(job.id);
      }

      await queue.close();

      return triggerJobResponseSchema.parse({
        job_ids: jobIds,
        queue_name: "research-technical",
        enqueued_at: Date.now(),
      });
    } catch (error) {
      return sendError(
        reply,
        503,
        "ENQUEUE_ERROR",
        error instanceof Error ? error.message : "Failed to enqueue technical analysis jobs",
      );
    } finally {
      await redis.quit();
    }
  });

  // Phase 6: Get technical analysis results
  app.get("/v1/research-runs/:id/technical", async (request, reply) => {
    const runId = z.string().uuid().safeParse((request.params as { id: string }).id);
    if (!runId.success) {
      return sendError(reply, 400, "INVALID_RUN_ID", "Research run ID must be a valid UUID");
    }

    const run = await getResearchRunById(runId.data);
    if (!run) {
      return sendError(reply, 404, "RUN_NOT_FOUND", `Research run ${runId.data} not found`);
    }

    const rows = await listCandidateReports(runId.data);
    return candidateListResponseSchema.parse({
      run_id: runId.data,
      items: rows.map(mapCandidateReport),
    });
  });

  // Phase 6: Trigger risk analysis
  app.post("/v1/research-runs/:id/risk", async (request, reply) => {
    const runId = z.string().uuid().safeParse((request.params as { id: string }).id);
    if (!runId.success) {
      return sendError(reply, 400, "INVALID_RUN_ID", "Research run ID must be a valid UUID");
    }

    const body = parseOptionalJsonBody(triggerAnalysisRequestSchema, request.body);
    if (!body.success) {
      return sendError(reply, 400, "INVALID_REQUEST", body.error.message);
    }

    const run = await getResearchRunById(runId.data);
    if (!run) {
      return sendError(reply, 404, "RUN_NOT_FOUND", `Research run ${runId.data} not found`);
    }

    const redis = new Redis(config.redisUrl, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: true,
    });

    try {
      await redis.connect();
      const queue = createQueue("research-risk", redis);

      let candidates = await listCandidateReports(runId.data);
      if (body.data.candidate_ids && body.data.candidate_ids.length > 0) {
        candidates = candidates.filter((c) =>
          body.data.candidate_ids!.includes(c.id),
        );
      }

      const jobIds: string[] = [];
      for (const candidate of candidates) {
        const job = await queue.add(`risk-${candidate.id}`, {
          jobId: `risk-${candidate.id}-${Date.now()}`,
          enqueuedAt: Date.now(),
          researchRunId: runId.data,
          candidateId: candidate.id,
          ticker: candidate.ticker,
        });
        if (job.id) jobIds.push(job.id);
      }

      await queue.close();

      return triggerJobResponseSchema.parse({
        job_ids: jobIds,
        queue_name: "research-risk",
        enqueued_at: Date.now(),
      });
    } catch (error) {
      return sendError(
        reply,
        503,
        "ENQUEUE_ERROR",
        error instanceof Error ? error.message : "Failed to enqueue risk analysis jobs",
      );
    } finally {
      await redis.quit();
    }
  });

  // Phase 6: Get risk analysis results
  app.get("/v1/research-runs/:id/risk", async (request, reply) => {
    const runId = z.string().uuid().safeParse((request.params as { id: string }).id);
    if (!runId.success) {
      return sendError(reply, 400, "INVALID_RUN_ID", "Research run ID must be a valid UUID");
    }

    const run = await getResearchRunById(runId.data);
    if (!run) {
      return sendError(reply, 404, "RUN_NOT_FOUND", `Research run ${runId.data} not found`);
    }

    const rows = await listCandidateReports(runId.data);
    return candidateListResponseSchema.parse({
      run_id: runId.data,
      items: rows.map(mapCandidateReport),
    });
  });

  // Phase 6: Trigger orchestrator
  app.post("/v1/research-runs/:id/orchestrator", async (request, reply) => {
    const runId = z.string().uuid().safeParse((request.params as { id: string }).id);
    if (!runId.success) {
      return sendError(reply, 400, "INVALID_RUN_ID", "Research run ID must be a valid UUID");
    }

    const run = await getResearchRunById(runId.data);
    if (!run) {
      return sendError(reply, 404, "RUN_NOT_FOUND", `Research run ${runId.data} not found`);
    }

    const redis = new Redis(config.redisUrl, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: true,
    });

    try {
      await redis.connect();
      const queue = createQueue("research-orchestrator", redis);

      const job = await queue.add(`orchestrator-${runId.data}`, {
        jobId: `orchestrator-${runId.data}-${Date.now()}`,
        enqueuedAt: Date.now(),
        researchRunId: runId.data,
      });

      await queue.close();

      return triggerJobResponseSchema.parse({
        job_ids: job.id ? [job.id] : [],
        queue_name: "research-orchestrator",
        enqueued_at: Date.now(),
      });
    } catch (error) {
      return sendError(
        reply,
        503,
        "ENQUEUE_ERROR",
        error instanceof Error ? error.message : "Failed to enqueue orchestrator job",
      );
    } finally {
      await redis.quit();
    }
  });

  // Phase 6: Get orchestrator results (trade plans)
  app.get("/v1/research-runs/:id/orchestrator", async (request, reply) => {
    const runId = z.string().uuid().safeParse((request.params as { id: string }).id);
    if (!runId.success) {
      return sendError(reply, 400, "INVALID_RUN_ID", "Research run ID must be a valid UUID");
    }

    const run = await getResearchRunById(runId.data);
    if (!run) {
      return sendError(reply, 404, "RUN_NOT_FOUND", `Research run ${runId.data} not found`);
    }

    const rows = await listTradePlans(runId.data);
    return tradePlanListResponseSchema.parse({
      run_id: runId.data,
      items: rows.map(mapTradePlan),
    });
  });

  // Phase 8: Alert endpoints
  // GET /v1/alerts - List all alerts with optional filters
  app.get("/v1/alerts", async (request, reply) => {
    const querySchema = z.object({
      limit: z
        .string()
        .optional()
        .transform((value) =>
          value === undefined ? 100 : Number.parseInt(value, 10),
        )
        .pipe(z.number().int().min(1).max(500)),
      research_run_id: z.string().uuid().optional(),
      ticker: z.string().optional(),
      severity: z.enum(["info", "warning", "critical"]).optional(),
      delivery_status: z
        .enum([
          "queued",
          "suppressed_by_kill_switch",
          "delivered",
          "failed",
          "dry_run",
        ])
        .optional(),
    });

    const query = querySchema.safeParse(request.query);
    if (!query.success) {
      return sendError(reply, 400, "INVALID_QUERY", query.error.message);
    }

    const listParams: {
      limit: number;
      researchRunId?: string;
      ticker?: string;
      severity?: string;
      deliveryStatus?: string;
    } = {
      limit: query.data.limit,
    };
    
    if (query.data.research_run_id) {
      listParams.researchRunId = query.data.research_run_id;
    }
    if (query.data.ticker) {
      listParams.ticker = query.data.ticker;
    }
    if (query.data.severity) {
      listParams.severity = query.data.severity;
    }
    if (query.data.delivery_status) {
      listParams.deliveryStatus = query.data.delivery_status;
    }

    const alerts = await listAlerts(listParams);

    return {
      items: alerts.map((alert) => ({
        id: alert.id,
        research_run_id: alert.researchRunId,
        ticker: alert.ticker,
        alert_type: alert.alertType,
        severity: alert.severity,
        message: alert.message,
        delivery_status: alert.deliveryStatus,
        delivery_attempts: alert.deliveryAttempts,
        last_delivery_attempt_utc: alert.lastDeliveryAttemptUtc
          ? toUtcIso(alert.lastDeliveryAttemptUtc)
          : null,
        delivered_at_utc: alert.deliveredAtUtc
          ? toUtcIso(alert.deliveredAtUtc)
          : null,
        failure_reason: alert.failureReason,
        metadata: alert.metadataJson,
        created_at_utc: toUtcIso(alert.createdAtUtc),
      })),
    };
  });

  // GET /v1/alerts/:id - Get a specific alert by ID
  app.get("/v1/alerts/:id", async (request, reply) => {
    const alertId = z
      .string()
      .uuid()
      .safeParse((request.params as { id: string }).id);
    if (!alertId.success) {
      return sendError(
        reply,
        400,
        "INVALID_ALERT_ID",
        "Alert ID must be a valid UUID",
      );
    }

    const alert = await getAlertById(alertId.data);
    if (!alert) {
      return sendError(
        reply,
        404,
        "ALERT_NOT_FOUND",
        `Alert ${alertId.data} not found`,
      );
    }

    return {
      id: alert.id,
      research_run_id: alert.researchRunId,
      ticker: alert.ticker,
      alert_type: alert.alertType,
      severity: alert.severity,
      message: alert.message,
      delivery_status: alert.deliveryStatus,
      delivery_attempts: alert.deliveryAttempts,
      last_delivery_attempt_utc: alert.lastDeliveryAttemptUtc
        ? toUtcIso(alert.lastDeliveryAttemptUtc)
        : null,
      delivered_at_utc: alert.deliveredAtUtc
        ? toUtcIso(alert.deliveredAtUtc)
        : null,
      failure_reason: alert.failureReason,
      metadata: alert.metadataJson,
      created_at_utc: toUtcIso(alert.createdAtUtc),
    };
  });

  // POST /v1/research-runs/:id/alerts - Enqueue an alert for a research run
  app.post("/v1/research-runs/:id/alerts", async (request, reply) => {
    const runId = z
      .string()
      .uuid()
      .safeParse((request.params as { id: string }).id);
    if (!runId.success) {
      return sendError(
        reply,
        400,
        "INVALID_RUN_ID",
        "Research run ID must be a valid UUID",
      );
    }

    const run = await getResearchRunById(runId.data);
    if (!run) {
      return sendError(
        reply,
        404,
        "RUN_NOT_FOUND",
        `Research run ${runId.data} not found`,
      );
    }

    const bodySchema = z.object({
      alert_type: z.enum([
        "research_complete",
        "high_conviction_signal",
        "risk_threshold_breach",
        "trade_executed",
      ]),
      severity: z.enum(["info", "warning", "critical"]).default("info"),
      message: z.string().min(1).max(1000),
      ticker: z.string().optional(),
    });

    const body = bodySchema.safeParse(request.body);
    if (!body.success) {
      return sendError(reply, 400, "INVALID_BODY", body.error.message);
    }

    const redis = new Redis(config.redisUrl);
    try {
      const queue = createQueue("notify-alerts", redis);

      const jobId = `alert-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
      await queue.add(
        "notify-alert",
        {
          jobId,
          enqueuedAt: Date.now(),
          researchRunId: runId.data,
          ticker: body.data.ticker,
          alertType: body.data.alert_type,
          severity: body.data.severity,
          message: body.data.message,
        },
        {
          jobId,
          attempts: 3,
          backoff: {
            type: "exponential",
            delay: 5000,
          },
        },
      );

      return {
        job_id: jobId,
        queued: true,
        message: "Alert enqueued for processing",
      };
    } finally {
      await redis.quit();
    }
  });

  // Scorecard API endpoint
  app.get("/v1/scorecard", async (request, reply) => {
    const query = z.object({
      rolling_days: z
        .string()
        .optional()
        .transform((value) => (value === undefined ? 60 : Number.parseInt(value, 10)))
        .pipe(z.number().int().min(1).max(365)),
    }).safeParse(request.query);

    if (!query.success) {
      return sendError(reply, 400, "INVALID_QUERY", query.error.message);
    }

    const { getScorecard } = await import("./scorecard.js");
    const stats = await getScorecard(query.data.rolling_days);
    return stats;
  });

  app.get("/v1/accuracy", async (request, reply) => {
    const query = setupListQuerySchema.safeParse(request.query);
    if (!query.success) {
      return sendError(reply, 400, "INVALID_QUERY", query.error.message);
    }
    const { getAccuracy } = await import("./accuracy.js");
    return getAccuracy(query.data.rolling_days);
  });

  // Small-gap forward test: read-only comparison of picks with a small entry gap versus the rest.
  app.get("/v1/accuracy/small-gap", async () => {
    const { getSmallGapReport } = await import("./small-gap.js");
    return getSmallGapReport();
  });

  app.get("/v1/setups", async (request, reply) => {
    const query = setupListQuerySchema.safeParse(request.query);
    if (!query.success) {
      return sendError(reply, 400, "INVALID_QUERY", query.error.message);
    }
    return getSetupScorecard({ rollingDays: query.data.rolling_days });
  });

  app.get("/v1/setups/picks", async (request, reply) => {
    const query = setupPicksQuerySchema.safeParse(request.query);
    if (!query.success) {
      return sendError(reply, 400, "INVALID_QUERY", query.error.message);
    }
    return getSetupPicks({
      setupType: query.data.setup_type,
      direction: query.data.direction,
      rollingDays: query.data.rolling_days,
      limit: query.data.limit,
    });
  });

  app.get("/v1/performance", async (request, reply) => {
    const query = performanceQuerySchema.safeParse(request.query);
    if (!query.success) {
      return sendError(reply, 400, "INVALID_QUERY", query.error.message);
    }
    return getPaperPerformance({
      rollingDays: query.data.rolling_days,
      notional: query.data.notional,
    });
  });

  app.get("/v1/tickers/:symbol", async (request, reply) => {
    const symbolParam = (request.params as { symbol: string }).symbol;
    const { loadTickerDetail, normalizeTickerSymbol } = await import("./ticker-detail.js");
    const normalized = normalizeTickerSymbol(symbolParam);
    if (!normalized.ok) {
      return sendError(reply, 400, "INVALID_SYMBOL", normalized.message);
    }

    try {
      const detail = await loadTickerDetail(normalized.symbol);
      if (detail === null) {
        return sendError(
          reply,
          404,
          "TICKER_NOT_FOUND",
          `No data found for ticker ${normalized.symbol}`,
        );
      }
      return detail;
    } catch (error) {
      return sendError(
        reply,
        500,
        "TICKER_FETCH_ERROR",
        error instanceof Error ? error.message : "Failed to fetch ticker data",
      );
    }
  });

  app.get("/v1/watchlist/alerts", async (request, reply) => {
    const querySchema = z.object({
      limit: z
        .string()
        .optional()
        .transform((value) => (value === undefined ? 50 : Number.parseInt(value, 10)))
        .pipe(z.number().int().min(1).max(200)),
      symbol: z.string().optional(),
    });
    const query = querySchema.safeParse(request.query);
    if (!query.success) {
      return sendError(reply, 400, "INVALID_QUERY", query.error.message);
    }

    let symbol: string | undefined;
    if (query.data.symbol !== undefined && query.data.symbol.trim().length > 0) {
      const parsed = watchlistSymbolInputSchema.safeParse(query.data.symbol);
      if (!parsed.success) {
        return sendError(
          reply,
          400,
          "INVALID_SYMBOL",
          "Symbol must be 1-16 characters and contain only letters, numbers, dots, or dashes",
        );
      }
      symbol = parsed.data;
    }

    const rows = await listWatchlistCatalystAlerts({
      limit: query.data.limit,
      ...(symbol ? { symbol } : {}),
    });
    return watchlistCatalystAlertListResponseSchema.parse({
      delivery: "dashboard_only",
      items: rows.map((row) => ({
        id: row.id,
        symbol: row.symbol,
        research_run_id: row.researchRunId,
        candidate_report_id: row.candidateReportId,
        reason: row.reason,
        setup_type: row.setupType,
        catalyst_summary: row.catalystSummary,
        session_date_et: row.sessionDateEt,
        prior_session_date_et: row.priorSessionDateEt,
        severity: row.severity,
        message: row.message,
        created_at_utc: toUtcIso(row.createdAtUtc),
      })),
    });
  });

  app.get("/v1/watchlist", async () => {
    const rows = await listWatchlist();
    return watchlistListResponseSchema.parse({
      items: rows.map((row) => ({
        symbol: row.symbol,
        created_at_utc: toUtcIso(row.createdAtUtc),
      })),
    });
  });

  app.post("/v1/watchlist", async (request, reply) => {
    const parsed = parseWatchlistSymbol({ body: request.body, query: request.query });
    if (!parsed.ok) {
      return sendError(reply, 400, "INVALID_SYMBOL", parsed.message);
    }
    const result = await addWatchlistSymbol(parsed.symbol);
    const payload = watchlistMutationResponseSchema.parse({
      symbol: result.row.symbol,
      starred: true,
      created_at_utc: toUtcIso(result.row.createdAtUtc),
    });
    return reply.code(result.created ? 201 : 200).send(payload);
  });

  app.delete("/v1/watchlist", async (request, reply) => {
    const parsed = parseWatchlistSymbol({ body: request.body, query: request.query });
    if (!parsed.ok) {
      return sendError(reply, 400, "INVALID_SYMBOL", parsed.message);
    }
    await removeWatchlistSymbol(parsed.symbol);
    return watchlistMutationResponseSchema.parse({
      symbol: parsed.symbol,
      starred: false,
      created_at_utc: null,
    });
  });
}
