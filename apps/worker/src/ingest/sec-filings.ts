import {
  createSecEdgarClient,
  FIXTURE_SEC_DATA_QUALITY_FLAGS,
  FIXTURE_SEC_FILINGS,
  ProviderNotConfiguredError,
  type SecCompanySubmissions,
} from "@mrd/providers";
import {
  insertSourceDocument,
  insertSourceRawPayload,
  upsertSecFiling,
} from "@mrd/db";
import { envString, getAppConfig, parseUtcIso } from "@mrd/shared";
import type { IngestSecFilingsJob } from "../queues/payloads.js";
import { lookbackCutoffUtc } from "./dates.js";
import { sha256Hex } from "./hash.js";

export type SecIngestResult = {
  provider: string;
  filingsPersisted: number;
  tickersMissingCik: string[];
};

function requireSecUserAgent(): string {
  const secUserAgent = envString("SEC_USER_AGENT", process.env.SEC_USER_AGENT ?? "");
  if (!secUserAgent || secUserAgent.toLowerCase().includes("example.com")) {
    throw new ProviderNotConfiguredError(
      "SEC_USER_AGENT is not configured or contains placeholder. Set SEC_USER_AGENT with your app name and contact email.",
    );
  }
  return secUserAgent;
}

function secDocumentUrl(
  cik: string,
  accessionNumber: string,
  primaryDocument: string | undefined,
): string {
  const cikNumeric = String(Number.parseInt(cik, 10) || cik.replace(/^0+/, "") || cik);
  const accessionDir = accessionNumber.replaceAll("-", "");
  if (!primaryDocument) {
    return `https://www.sec.gov/Archives/edgar/data/${cikNumeric}/${accessionDir}/`;
  }
  return `https://www.sec.gov/Archives/edgar/data/${cikNumeric}/${accessionDir}/${primaryDocument}`;
}

function filingTimestampUtc(
  acceptanceDateTime: string | undefined,
  filingDate: string,
): Date {
  if (acceptanceDateTime && acceptanceDateTime.length > 0) {
    try {
      return parseUtcIso(acceptanceDateTime);
    } catch {
      // Fall through to filing date. Do not invent an instant.
    }
  }
  return parseUtcIso(`${filingDate}T00:00:00.000Z`);
}

async function persistFiling(params: {
  cik: string;
  ticker: string;
  accessionNumber: string;
  formType: string;
  filedAtUtc: Date;
  documentUrl: string;
  title: string;
  ingestedAtUtc: Date;
  rawProvider: string;
  rawPayload: string;
}): Promise<void> {
  const contentSha256 = sha256Hex(params.rawPayload);
  const sourceDocument = await insertSourceDocument({
    sourceType: "SEC_filing",
    issuerTicker: params.ticker,
    title: params.title,
    url: params.documentUrl,
    publishedOrFiledAtUtc: params.filedAtUtc,
    ingestedAtUtc: params.ingestedAtUtc,
    contentSha256,
    reliabilityScore: null,
  });
  await insertSourceRawPayload({
    sourceDocumentId: sourceDocument?.id ?? null,
    provider: params.rawProvider,
    contentType: "application/json",
    payload: params.rawPayload,
    contentSha256,
    fetchedAtUtc: params.ingestedAtUtc,
  });
  await upsertSecFiling({
    cik: params.cik,
    ticker: params.ticker,
    accessionNumber: params.accessionNumber,
    formType: params.formType,
    filedAtUtc: params.filedAtUtc,
    documentUrl: params.documentUrl,
    sourceDocumentId: sourceDocument?.id ?? null,
  });
}

async function ingestFixtureFilings(
  data: IngestSecFilingsJob,
): Promise<SecIngestResult> {
  const wantedTickers = new Set(data.tickers.map((ticker) => ticker.toUpperCase()));
  const wantedForms = new Set(data.filingTypes);
  const cutoff = lookbackCutoffUtc(data.lookbackDays);
  const ingestedAtUtc = new Date();
  let filingsPersisted = 0;

  for (const filing of FIXTURE_SEC_FILINGS) {
    if (!wantedTickers.has(filing.ticker)) {
      continue;
    }
    if (!wantedForms.has(filing.form_type)) {
      continue;
    }
    const filedAtUtc = parseUtcIso(filing.filed_at_utc);
    if (filedAtUtc.getTime() < cutoff.getTime()) {
      continue;
    }
    const rawPayload = JSON.stringify({
      fixture: true,
      data_quality_flags: FIXTURE_SEC_DATA_QUALITY_FLAGS,
      filing,
    });
    await persistFiling({
      cik: filing.cik,
      ticker: filing.ticker,
      accessionNumber: filing.accession_number,
      formType: filing.form_type,
      filedAtUtc,
      documentUrl: filing.document_url,
      title: filing.title,
      ingestedAtUtc,
      rawProvider: "mock",
      rawPayload,
    });
    filingsPersisted += 1;
  }

  return {
    provider: "mock",
    filingsPersisted,
    tickersMissingCik: [...wantedTickers].filter(
      (ticker) => !FIXTURE_SEC_FILINGS.some((filing) => filing.ticker === ticker),
    ),
  };
}

function recentFilings(
  submissions: SecCompanySubmissions,
  ticker: string,
  wantedForms: Set<string>,
  cutoff: Date,
): Array<{
  accessionNumber: string;
  formType: string;
  filedAtUtc: Date;
  documentUrl: string;
  title: string;
}> {
  const recent = submissions.filings.recent;
  const count = recent.accessionNumber.length;
  const rows = [];
  for (let index = 0; index < count; index += 1) {
    const formType = recent.form[index];
    const accessionNumber = recent.accessionNumber[index];
    const filingDate = recent.filingDate[index];
    if (!formType || !accessionNumber || !filingDate) {
      continue;
    }
    if (!wantedForms.has(formType)) {
      continue;
    }
    const filedAtUtc = filingTimestampUtc(
      recent.acceptanceDateTime[index],
      filingDate,
    );
    if (filedAtUtc.getTime() < cutoff.getTime()) {
      continue;
    }
    const primaryDocument = recent.primaryDocument[index];
    const documentUrl = secDocumentUrl(
      submissions.cik,
      accessionNumber,
      primaryDocument,
    );
    const description = recent.primaryDocDescription[index] || formType;
    rows.push({
      accessionNumber,
      formType,
      filedAtUtc,
      documentUrl,
      title: `${ticker} ${formType} ${description}`.trim(),
    });
  }
  return rows;
}

export async function ingestSecFilings(
  data: IngestSecFilingsJob,
): Promise<SecIngestResult> {
  const config = getAppConfig();
  if (config.enableDevFixtures) {
    return ingestFixtureFilings(data);
  }

  requireSecUserAgent();
  const client = createSecEdgarClient();
  const tickerMap = await client.getTickerToCikMap();
  const wantedForms = new Set(data.filingTypes);
  const cutoff = lookbackCutoffUtc(data.lookbackDays);
  const ingestedAtUtc = new Date();
  const tickersMissingCik: string[] = [];
  let filingsPersisted = 0;

  for (const ticker of data.tickers) {
    const symbol = ticker.toUpperCase();
    const cik = tickerMap[symbol];
    if (!cik) {
      tickersMissingCik.push(symbol);
      console.log(
        `[ingest-sec-filings] No CIK in EDGAR ticker map for ${symbol}; skipping without inventing a CIK`,
      );
      continue;
    }
    const { data: submissions, raw } = await client.getCompanySubmissionsWithRaw(cik);
    await insertSourceRawPayload({
      sourceDocumentId: null,
      provider: "sec_edgar",
      contentType: "application/json",
      payload: raw,
      contentSha256: sha256Hex(raw),
      fetchedAtUtc: ingestedAtUtc,
    });
    const filings = recentFilings(submissions, symbol, wantedForms, cutoff);
    for (const filing of filings) {
      await persistFiling({
        cik,
        ticker: symbol,
        accessionNumber: filing.accessionNumber,
        formType: filing.formType,
        filedAtUtc: filing.filedAtUtc,
        documentUrl: filing.documentUrl,
        title: filing.title,
        ingestedAtUtc,
        rawProvider: "sec_edgar",
        rawPayload: JSON.stringify({
          cik,
          ticker: symbol,
          accession_number: filing.accessionNumber,
          form_type: filing.formType,
          filed_at_utc: filing.filedAtUtc.toISOString(),
          document_url: filing.documentUrl,
        }),
      });
      filingsPersisted += 1;
    }
  }

  return {
    provider: "sec_edgar",
    filingsPersisted,
    tickersMissingCik,
  };
}
