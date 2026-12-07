/**
 * Honest accuracy report: unique picks, Wilson intervals, and excess vs sector ETF.
 * Read-only. Scoring lives in @mrd/scoring.
 */

import { listPickAccuracyRows, type PickAccuracyRow } from "@mrd/db";
import { buildAccuracyReport, type AccuracyPickRow, type AccuracyReport } from "@mrd/scoring";

export function toAccuracyPickRow(row: PickAccuracyRow): AccuracyPickRow {
  return {
    ticker: row.ticker,
    sector: row.sector,
    side: row.side,
    entryDateEt: row.entryDateEt,
    setupType: row.setupType.trim(),
    day1ReturnPct: row.day1ReturnPct,
    day5ReturnPct: row.day5ReturnPct,
    day1ExcessPct: row.day1ExcessPct,
    day5ExcessPct: row.day5ExcessPct,
    createdAtMs: row.reportDateUtc.getTime(),
  };
}

export async function getAccuracy(rollingDays: number | null): Promise<AccuracyReport> {
  const rows = await listPickAccuracyRows(rollingDays === null ? {} : { rollingDays });
  return buildAccuracyReport(rows.map(toAccuracyPickRow), { rollingDays });
}
