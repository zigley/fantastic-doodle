import type { Job } from "bullmq";
import crypto from "node:crypto";
import {
  createMarketDataProvider,
  ProviderNotConfiguredError,
} from "@mrd/providers";
import {
  insertSourceDocuments,
  insertNewsEvents,
  type SourceDocumentInsert,
  type NewsEventInsert,
} from "@mrd/db";
import { subtractUtcHours, toUtcIso } from "@mrd/shared";
import type { IngestNewsJob } from "../queues/payloads.js";
import { ingestNewsJobSchema } from "../queues/payloads.js";

/**
 * Processor for news ingestion jobs.
 * Fetches Alpaca news articles and stores them in news_events / source_documents.
 */
export async function processIngestNews(
  job: Job<IngestNewsJob>,
): Promise<void> {
  const data = ingestNewsJobSchema.parse(job.data);

  // Populate tickers from all active universes if empty
  let tickers = data.tickers;
  if (!tickers || tickers.length === 0) {
    const { getLatestUniverseTickers } = await import("@mrd/db");
    const tickerSet = new Set<string>();
    
    // IT universe (always active)
    const itTickers = await getLatestUniverseTickers("Information Technology");
    itTickers.forEach((t) => tickerSet.add(t));

    // Health Care universe (default: enabled)
    if (process.env.ENABLE_HEALTHCARE_UNIVERSE !== "false") {
      const hcTickers = await getLatestUniverseTickers("Health Care");
      hcTickers.forEach((t) => tickerSet.add(t));
    }

    // Energy universe (default: enabled)
    if (process.env.ENABLE_ENERGY_UNIVERSE !== "false") {
      const energyTickers = await getLatestUniverseTickers("Energy");
      energyTickers.forEach((t) => tickerSet.add(t));
    }

    // Financials / Industrials / Consumer Discretionary (static seeds; default: enabled)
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

    // Small Cap universe (default: enabled)
    if (process.env.ENABLE_SMALL_CAP_UNIVERSE !== "false") {
      const scTickers = await getLatestUniverseTickers("Small Cap");
      scTickers.forEach((t) => tickerSet.add(t));
    }

    // OTC universe (default: disabled)
    if (process.env.ENABLE_OTC_UNIVERSE === "true") {
      const otcTickers = await getLatestUniverseTickers("OTC");
      otcTickers.forEach((t) => tickerSet.add(t));
    }

    tickers = Array.from(tickerSet);
    const activeLabels = ["IT"];
    if (process.env.ENABLE_HEALTHCARE_UNIVERSE !== "false") activeLabels.push("Health Care");
    if (process.env.ENABLE_ENERGY_UNIVERSE !== "false") activeLabels.push("Energy");
    if (process.env.ENABLE_FINANCIALS_UNIVERSE !== "false") activeLabels.push("Financials");
    if (process.env.ENABLE_INDUSTRIALS_UNIVERSE !== "false") activeLabels.push("Industrials");
    if (process.env.ENABLE_CONSUMER_DISCRETIONARY_UNIVERSE !== "false") activeLabels.push("Consumer Discretionary");
    if (process.env.ENABLE_SMALL_CAP_UNIVERSE !== "false") activeLabels.push("Small Cap");
    if (process.env.ENABLE_OTC_UNIVERSE === "true") activeLabels.push("OTC");
    console.log(`[ingest-news] Populated ${tickers.length} tickers from active universes (${activeLabels.join(" + ")})`);
  }

  if (tickers.length === 0) {
    console.log(`[ingest-news] No tickers to process, skipping`);
    return;
  }

  console.log(
    `[ingest-news] Processing job ${data.jobId} for ${tickers.length} tickers, lookback ${data.lookbackHours}h`,
  );

  const alpacaKeyId = process.env.ALPACA_API_KEY_ID;
  const alpacaSecretKey = process.env.ALPACA_API_SECRET_KEY;

  if (!alpacaKeyId || !alpacaSecretKey) {
    throw new ProviderNotConfiguredError(
      "Alpaca API keys not configured. Set ALPACA_API_KEY_ID and ALPACA_API_SECRET_KEY to ingest news.",
    );
  }

  // Keys were required above. Pin Alpaca so MARKET_DATA_PROVIDER=mock (the
  // .env.example default, also filled in by loadProjectEnv) cannot persist
  // fabricated headlines into news_events / source_documents.
  const provider = createMarketDataProvider("alpaca");

  const startUtc = toUtcIso(subtractUtcHours(new Date(), data.lookbackHours));

  console.log(
    `[ingest-news] Provider=${provider.name} since=${startUtc} symbols=${tickers.slice(0, 5).join(",")}${tickers.length > 5 ? `... (+${tickers.length - 5} more)` : ""}`,
  );

  const articles = await provider.getNews(tickers, startUtc, 50);

  if (articles.length === 0) {
    console.log(`[ingest-news] No news articles fetched, skipping`);
    return;
  }

  console.log(`[ingest-news] Fetched ${articles.length} news articles`);

  const sourceDocsToInsert: SourceDocumentInsert[] = [];
  const contentHashMap = new Map<string, string>();

  for (const article of articles) {
    const contentHash = crypto
      .createHash("sha256")
      .update(article.headline + article.summary)
      .digest("hex");
    
    contentHashMap.set(article.url, contentHash);

    sourceDocsToInsert.push({
      sourceType: "news",
      // NOTE: Multi-ticker articles currently map to only the first ticker.
      // news_events table captures all tickers, but source_documents.issuer_ticker keeps only the first.
      // This is a known limitation; not fixing in this phase.
      issuerTicker: article.symbols.length > 0 ? article.symbols[0]! : null,
      title: article.headline,
      url: article.url,
      publishedOrFiledAtUtc: new Date(article.published_at),
      contentSha256: contentHash,
      reliabilityScore: null,
    });
  }

  const insertedDocs = await insertSourceDocuments(sourceDocsToInsert);
  console.log(`[ingest-news] Inserted ${insertedDocs.length} source documents (deduplicated)`);

  const urlToDocId = new Map<string, string>();
  for (const doc of insertedDocs) {
    urlToDocId.set(doc.url, doc.id);
  }

  const newsEventsToInsert: NewsEventInsert[] = [];
  for (const article of articles) {
    const contentHash = contentHashMap.get(article.url)!;
    const sourceDocId = urlToDocId.get(article.url) ?? null;

    for (const symbol of article.symbols) {
      newsEventsToInsert.push({
        ticker: symbol,
        headline: article.headline,
        url: article.url,
        publishedAtUtc: new Date(article.published_at),
        contentSha256: contentHash,
        summary: article.summary,
        sourceDocumentId: sourceDocId,
      });
    }
  }

  const insertedEvents = await insertNewsEvents(newsEventsToInsert);
  console.log(`[ingest-news] Inserted ${insertedEvents.length} news events (deduplicated)`);

  console.log(`[ingest-news] Job ${data.jobId} completed`);
}
