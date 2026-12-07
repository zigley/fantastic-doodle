import { FIXTURE_DATA_QUALITY_FLAGS, FIXTURE_DISCLAIMER } from "../market-data/fixtures.js";

export type FixtureSecFiling = {
  cik: string;
  ticker: string;
  accession_number: string;
  form_type: "10-K" | "10-Q" | "8-K" | "DEF 14A";
  filed_at_utc: string;
  document_url: string;
  title: string;
  primary_document: string;
};

/**
 * Labeled development-only SEC metadata. Not EDGAR documents.
 * Served only when ENABLE_DEV_FIXTURES=true.
 */
export const FIXTURE_SEC_FILINGS: FixtureSecFiling[] = [
  {
    cik: "0000000001",
    ticker: "FIX1",
    accession_number: "0000000001-26-000001",
    form_type: "8-K",
    filed_at_utc: "2026-09-08T21:00:00.000Z",
    document_url:
      "https://example.invalid/mrd-fixtures/sec/FIX1/0000000001-26-000001/fixture-8k.html",
    title: "FIX1 fixture 8-K. Development fixture only. Not a real SEC filing.",
    primary_document: "fixture-8k.html",
  },
  {
    cik: "0000000001",
    ticker: "FIX1",
    accession_number: "0000000001-26-000002",
    form_type: "10-Q",
    filed_at_utc: "2026-09-10T21:00:00.000Z",
    document_url:
      "https://example.invalid/mrd-fixtures/sec/FIX1/0000000001-26-000002/fixture-10q.html",
    title: "FIX1 fixture 10-Q. Development fixture only. Not a real SEC filing.",
    primary_document: "fixture-10q.html",
  },
  {
    cik: "0000000002",
    ticker: "FIX2",
    accession_number: "0000000002-26-000001",
    form_type: "10-K",
    filed_at_utc: "2026-09-12T21:00:00.000Z",
    document_url:
      "https://example.invalid/mrd-fixtures/sec/FIX2/0000000002-26-000001/fixture-10k.html",
    title: "FIX2 fixture 10-K. Development fixture only. Not a real SEC filing.",
    primary_document: "fixture-10k.html",
  },
];

export const FIXTURE_SEC_DISCLAIMER = FIXTURE_DISCLAIMER;
export const FIXTURE_SEC_DATA_QUALITY_FLAGS = [
  ...FIXTURE_DATA_QUALITY_FLAGS,
  "not_a_real_sec_filing",
] as const;
