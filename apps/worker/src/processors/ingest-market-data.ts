import type { Job } from "bullmq";
import { BENCHMARK_SYMBOLS } from "@mrd/scoring";
import { ingestMarketData } from "../ingest/market-data.js";
import type { IngestMarketDataJob } from "../queues/payloads.js";
import { ingestMarketDataJobSchema } from "../queues/payloads.js";

function resolveDateRange(
  startDate: string,
  endDate: string,
): { startUtc: string; endUtc: string } {
  const start = new Date(`${startDate}T00:00:00.000Z`);
  let end = new Date(`${endDate}T23:59:59.999Z`);
  if (Number.isFinite(start.getTime()) && Number.isFinite(end.getTime())) {
    const spanMs = end.getTime() - start.getTime();
    // Scheduled jobs often use same-day start/end; widen so IEX daily bars are available.
    if (spanMs < 24 * 60 * 60 * 1000) {
      start.setUTCDate(start.getUTCDate() - 30);
    }
  }
  if (!Number.isFinite(end.getTime())) {
    end = new Date();
  }
  if (!Number.isFinite(start.getTime())) {
    const fallbackStart = new Date(end);
    fallbackStart.setUTCDate(fallbackStart.getUTCDate() - 30);
    return {
      startUtc: fallbackStart.toISOString(),
      endUtc: end.toISOString(),
    };
  }
  return { startUtc: start.toISOString(), endUtc: end.toISOString() };
}

async function populateTickers(data: IngestMarketDataJob): Promise<string[]> {
  let tickers = data.tickers;
  if (tickers.length > 0) {
    return tickers;
  }

  const { getLatestUniverseTickers } = await import("@mrd/db");
  const tickerSet = new Set<string>();

  const itTickers = await getLatestUniverseTickers("Information Technology");
  itTickers.forEach((t) => tickerSet.add(t));

  if (process.env.ENABLE_HEALTHCARE_UNIVERSE !== "false") {
    const hcTickers = await getLatestUniverseTickers("Health Care");
    hcTickers.forEach((t) => tickerSet.add(t));
  }

  if (process.env.ENABLE_ENERGY_UNIVERSE !== "false") {
    const energyTickers = await getLatestUniverseTickers("Energy");
    energyTickers.forEach((t) => tickerSet.add(t));
  }

  for (const [sector, flag] of [
    ["Financials", "ENABLE_FINANCIALS_UNIVERSE"],
    ["Industrials", "ENABLE_INDUSTRIALS_UNIVERSE"],
    ["Consumer Discretionary", "ENABLE_CONSUMER_DISCRETIONARY_UNIVERSE"],
  ] as const) {
    if (process.env[flag] !== "false") {
      const sectorTickers = await getLatestUniverseTickers(sector);
      sectorTickers.forEach((t) => tickerSet.add(t));
    }
  }

  if (process.env.ENABLE_SMALL_CAP_UNIVERSE !== "false") {
    const scTickers = await getLatestUniverseTickers("Small Cap");
    scTickers.forEach((t) => tickerSet.add(t));
  }

  if (process.env.ENABLE_OTC_UNIVERSE === "true") {
    const otcTickers = await getLatestUniverseTickers("OTC");
    otcTickers.forEach((t) => tickerSet.add(t));
  }

  // Sector ETFs and SPY, so graded picks can be compared with their sector's move.
  BENCHMARK_SYMBOLS.forEach((symbol) => tickerSet.add(symbol));

  tickers = Array.from(tickerSet);
  const activeLabels = ["IT"];
  if (process.env.ENABLE_HEALTHCARE_UNIVERSE !== "false") activeLabels.push("Health Care");
  if (process.env.ENABLE_ENERGY_UNIVERSE !== "false") activeLabels.push("Energy");
  if (process.env.ENABLE_FINANCIALS_UNIVERSE !== "false") activeLabels.push("Financials");
  if (process.env.ENABLE_INDUSTRIALS_UNIVERSE !== "false") activeLabels.push("Industrials");
  if (process.env.ENABLE_CONSUMER_DISCRETIONARY_UNIVERSE !== "false") {
    activeLabels.push("Consumer Discretionary");
  }
  if (process.env.ENABLE_SMALL_CAP_UNIVERSE !== "false") activeLabels.push("Small Cap");
  if (process.env.ENABLE_OTC_UNIVERSE === "true") activeLabels.push("OTC");
  console.log(
    `[ingest-market-data] Populated ${tickers.length} tickers from active universes (${activeLabels.join(" + ")})`,
  );
  return tickers;
}

function populateDates(data: IngestMarketDataJob): { startDate: string; endDate: string } {
  let startDate = data.startDate;
  let endDate = data.endDate;
  if (!startDate || !endDate) {
    const now = new Date();
    endDate = now.toISOString().split("T")[0]!;
    const start = new Date(now);
    start.setDate(start.getDate() - 30);
    startDate = start.toISOString().split("T")[0]!;
    console.log(
      `[ingest-market-data] Computed date range at runtime: ${startDate} to ${endDate}`,
    );
  }
  return { startDate, endDate };
}

/**
 * Persist Alpaca (or labeled FIX1/FIX2 fixture) bars and quotes.
 * Fails closed without keys when ENABLE_DEV_FIXTURES is false.
 * Empty tickers are filled from active universes; same-day ranges are widened.
 */
export async function processIngestMarketData(
  job: Job<IngestMarketDataJob>,
): Promise<void> {
  const data = ingestMarketDataJobSchema.parse(job.data);
  const tickers = await populateTickers(data);
  const { startDate, endDate } = populateDates(data);

  if (tickers.length === 0) {
    console.log(
      `[ingest-market-data] No tickers to process after runtime population, skipping job ${data.jobId}`,
    );
    return;
  }

  const { startUtc, endUtc } = resolveDateRange(startDate, endDate);

  console.log(
    `[ingest-market-data] Processing job ${data.jobId} for ${tickers.length} tickers`,
  );
  const result = await ingestMarketData({
    ...data,
    tickers,
    startDate: startUtc,
    endDate: endUtc,
  });
  console.log(
    `[ingest-market-data] Job ${data.jobId} completed provider=${result.provider} bars=${result.barsPersisted} quotes=${result.quotesPersisted}`,
  );
}
