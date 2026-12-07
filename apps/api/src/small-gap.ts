/**
 * Small-gap forward test report. Read-only: it only reports, and changes no scoring, ranking, or pick shown.
 * Scoring lives in @mrd/scoring.
 */

import { listPickSmallGapRows, type PickSmallGapRow } from "@mrd/db";
import { buildSmallGapReport, type SmallGapPickRow, type SmallGapReport } from "@mrd/scoring";

export function toSmallGapPickRow(row: PickSmallGapRow): SmallGapPickRow {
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
    entryGapPct: row.entryGapPct,
  };
}

export async function getSmallGapReport(): Promise<SmallGapReport> {
  const rows = await listPickSmallGapRows();
  return buildSmallGapReport(rows.map(toSmallGapPickRow));
}
