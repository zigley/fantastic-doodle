import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import { addCalendarDaysET, lastTradingDateET } from "@mrd/shared";
import { getDb } from "./client.js";
import { candidateReports, pickGradings } from "./schema.js";

/**
 * First Eastern Time calendar date included in a rolling grading window.
 * Anchored on the last NYSE/NASDAQ session, then shifted by calendar days
 * with the market-calendar helpers.
 */
export function gradingWindowStartET(rollingDays: number, asOf: Date = new Date()): string {
  if (!Number.isInteger(rollingDays) || rollingDays < 1) {
    throw new Error("gradingWindowStartET: rollingDays must be a positive integer");
  }
  return addCalendarDaysET(lastTradingDateET(asOf), -rollingDays);
}

function trimmedSetupSql() {
  return sql<string>`btrim(${pickGradings.setupType})`;
}

/**
 * Scout direction stored on the candidate packet when it is one of the four
 * desk directions. Otherwise the graded long/short side. Trimmed so a padded
 * value groups with the scorecard link.
 */
function displayDirectionSql() {
  return sql<string>`btrim(CASE
    WHEN ${candidateReports.outputJson}->>'direction' IN ('long', 'upside_watch', 'downside_watch', 'avoid')
      THEN ${candidateReports.outputJson}->>'direction'
    ELSE ${pickGradings.direction}
  END)`;
}

function gradedConditions(rollingDays?: number, asOf?: Date): SQL[] {
  const conditions: SQL[] = [sql`${pickGradings.day1ReturnPct} IS NOT NULL`];
  if (rollingDays !== undefined) {
    const startEt = gradingWindowStartET(rollingDays, asOf ?? new Date());
    conditions.push(
      sql`(${pickGradings.reportDateUtc} AT TIME ZONE 'America/New_York')::date >= ${startEt}::date`,
    );
  }
  return conditions;
}

export type SetupAggregateRow = {
  setupType: string;
  direction: string;
  count: unknown;
  day5Count: unknown;
  day1HitRate: unknown;
  day1AvgReturn: unknown;
  day1Best: unknown;
  day1Worst: unknown;
  day5HitRate: unknown;
  day5AvgReturn: unknown;
  day5Best: unknown;
  day5Worst: unknown;
};

export async function listSetupScorecardAggregates(params: {
  rollingDays?: number;
  asOf?: Date;
} = {}): Promise<SetupAggregateRow[]> {
  const setupType = trimmedSetupSql();
  const direction = displayDirectionSql();
  const rows = await getDb()
    .select({
      setupType,
      direction,
      count: sql<number>`count(*)::int`,
      day5Count: sql<number>`(count(*) FILTER (WHERE ${pickGradings.day5ReturnPct} IS NOT NULL))::int`,
      day1HitRate: sql<number | null>`
        (count(*) FILTER (WHERE ${pickGradings.day1ReturnPct} > 0))::float /
        NULLIF(count(*), 0) * 100
      `,
      day1AvgReturn: sql<number | null>`avg(${pickGradings.day1ReturnPct})`,
      day1Best: sql<number | null>`max(${pickGradings.day1ReturnPct})`,
      day1Worst: sql<number | null>`min(${pickGradings.day1ReturnPct})`,
      day5HitRate: sql<number | null>`
        (count(*) FILTER (WHERE ${pickGradings.day5ReturnPct} > 0))::float /
        NULLIF(count(*) FILTER (WHERE ${pickGradings.day5ReturnPct} IS NOT NULL), 0) * 100
      `,
      day5AvgReturn: sql<number | null>`avg(${pickGradings.day5ReturnPct})`,
      day5Best: sql<number | null>`max(${pickGradings.day5ReturnPct})`,
      day5Worst: sql<number | null>`min(${pickGradings.day5ReturnPct})`,
    })
    .from(pickGradings)
    .leftJoin(candidateReports, eq(pickGradings.candidateReportId, candidateReports.id))
    .where(and(...gradedConditions(params.rollingDays, params.asOf)))
    .groupBy(setupType, direction);

  return rows.map((row) => ({
    setupType: row.setupType,
    direction: row.direction,
    count: row.count,
    day5Count: row.day5Count,
    day1HitRate: row.day1HitRate,
    day1AvgReturn: row.day1AvgReturn,
    day1Best: row.day1Best,
    day1Worst: row.day1Worst,
    day5HitRate: row.day5HitRate,
    day5AvgReturn: row.day5AvgReturn,
    day5Best: row.day5Best,
    day5Worst: row.day5Worst,
  }));
}

export type GradedPickRow = {
  id: string;
  ticker: string;
  direction: string;
  setupType: string;
  reportDateUtc: Date;
  entryPrice: number | null;
  entryDateUtc: Date | null;
  day1ReturnPct: number | null;
  day5ReturnPct: number | null;
  /** Optional trailing-stop risk-managed exit. Null for picks graded before the guard existed or when it was off. */
  riskExitReturnPct?: number | null;
  riskExitReason?: string | null;
  riskExitDateUtc?: Date | null;
};

export async function listGradedPicksForSetup(params: {
  setupType: string;
  direction: string;
  rollingDays?: number;
  asOf?: Date;
  limit: number;
}): Promise<GradedPickRow[]> {
  const setupType = trimmedSetupSql();
  const direction = displayDirectionSql();
  const rows = await getDb()
    .select({
      id: pickGradings.id,
      ticker: pickGradings.ticker,
      direction,
      setupType,
      reportDateUtc: pickGradings.reportDateUtc,
      entryPrice: pickGradings.entryPrice,
      entryDateUtc: pickGradings.entryDateUtc,
      day1ReturnPct: pickGradings.day1ReturnPct,
      day5ReturnPct: pickGradings.day5ReturnPct,
      riskExitReturnPct: pickGradings.riskExitReturnPct,
      riskExitReason: pickGradings.riskExitReason,
      riskExitDateUtc: pickGradings.riskExitDateUtc,
    })
    .from(pickGradings)
    .leftJoin(candidateReports, eq(pickGradings.candidateReportId, candidateReports.id))
    .where(
      and(
        ...gradedConditions(params.rollingDays, params.asOf),
        sql`${setupType} = ${params.setupType.trim()}`,
        sql`${direction} = ${params.direction.trim()}`,
      ),
    )
    .orderBy(desc(pickGradings.reportDateUtc))
    .limit(params.limit);

  return rows.map((row) => ({
    id: row.id,
    ticker: row.ticker,
    direction: row.direction,
    setupType: row.setupType,
    reportDateUtc: row.reportDateUtc,
    entryPrice: row.entryPrice,
    entryDateUtc: row.entryDateUtc,
    day1ReturnPct: row.day1ReturnPct,
    day5ReturnPct: row.day5ReturnPct,
    riskExitReturnPct: row.riskExitReturnPct,
    riskExitReason: row.riskExitReason,
    riskExitDateUtc: row.riskExitDateUtc,
  }));
}

export type PaperPerformanceLegRow = {
  direction: string;
  entryPrice: number | null;
  day1ExitPrice: number | null;
  day1ExitDateUtc: Date | null;
  day1ReturnPct: number | null;
  day5ExitPrice: number | null;
  day5ExitDateUtc: Date | null;
  day5ReturnPct: number | null;
};

export async function listPaperPerformanceLegs(params: {
  rollingDays?: number;
  asOf?: Date;
} = {}): Promise<PaperPerformanceLegRow[]> {
  const direction = displayDirectionSql();
  const rows = await getDb()
    .select({
      direction,
      entryPrice: pickGradings.entryPrice,
      day1ExitPrice: pickGradings.day1ExitPrice,
      day1ExitDateUtc: pickGradings.day1ExitDateUtc,
      day1ReturnPct: pickGradings.day1ReturnPct,
      day5ExitPrice: pickGradings.day5ExitPrice,
      day5ExitDateUtc: pickGradings.day5ExitDateUtc,
      day5ReturnPct: pickGradings.day5ReturnPct,
    })
    .from(pickGradings)
    .leftJoin(candidateReports, eq(pickGradings.candidateReportId, candidateReports.id))
    .where(and(...gradedConditions(params.rollingDays, params.asOf)));

  return rows.map((row) => ({
    direction: row.direction,
    entryPrice: row.entryPrice,
    day1ExitPrice: row.day1ExitPrice,
    day1ExitDateUtc: row.day1ExitDateUtc,
    day1ReturnPct: row.day1ReturnPct,
    day5ExitPrice: row.day5ExitPrice,
    day5ExitDateUtc: row.day5ExitDateUtc,
    day5ReturnPct: row.day5ReturnPct,
  }));
}

export type PickAccuracyRow = {
  ticker: string;
  sector: string | null;
  /** Graded side: long or short. */
  side: string;
  /** Entry session date, YYYY-MM-DD in ET. */
  entryDateEt: string | null;
  setupType: string;
  day1ReturnPct: number | null;
  day5ReturnPct: number | null;
  day1ExcessPct: number | null;
  day5ExcessPct: number | null;
  reportDateUtc: Date;
};

/** Every graded, non-fixture pick with its benchmark-relative return. */
export async function listPickAccuracyRows(params: {
  rollingDays?: number;
  asOf?: Date;
} = {}): Promise<PickAccuracyRow[]> {
  const rows = await getDb()
    .select({
      ticker: pickGradings.ticker,
      sector: candidateReports.sector,
      side: pickGradings.direction,
      entryDateEt: sql<string | null>`to_char((${pickGradings.entryDateUtc} AT TIME ZONE 'America/New_York')::date, 'YYYY-MM-DD')`,
      setupType: pickGradings.setupType,
      day1ReturnPct: pickGradings.day1ReturnPct,
      day5ReturnPct: pickGradings.day5ReturnPct,
      day1ExcessPct: pickGradings.day1ExcessPct,
      day5ExcessPct: pickGradings.day5ExcessPct,
      reportDateUtc: pickGradings.reportDateUtc,
    })
    .from(pickGradings)
    .innerJoin(candidateReports, eq(pickGradings.candidateReportId, candidateReports.id))
    .where(
      and(
        ...gradedConditions(params.rollingDays, params.asOf),
        sql`${candidateReports.modelProvider} <> 'fixture'`,
      ),
    );
  return rows;
}

export type PickSmallGapRow = PickAccuracyRow & {
  /** Logged entry gap in percent, or null when the prior session bar was not stored. */
  entryGapPct: number | null;
};

/** Graded, non-fixture picks with the logged entry gap. Read-only; feeds the small-gap forward test. */
export async function listPickSmallGapRows(): Promise<PickSmallGapRow[]> {
  const rows = await getDb()
    .select({
      ticker: pickGradings.ticker,
      sector: candidateReports.sector,
      side: pickGradings.direction,
      entryDateEt: sql<string | null>`to_char((${pickGradings.entryDateUtc} AT TIME ZONE 'America/New_York')::date, 'YYYY-MM-DD')`,
      setupType: pickGradings.setupType,
      day1ReturnPct: pickGradings.day1ReturnPct,
      day5ReturnPct: pickGradings.day5ReturnPct,
      day1ExcessPct: pickGradings.day1ExcessPct,
      day5ExcessPct: pickGradings.day5ExcessPct,
      reportDateUtc: pickGradings.reportDateUtc,
      entryGapPct: pickGradings.entryGapPct,
    })
    .from(pickGradings)
    .innerJoin(candidateReports, eq(pickGradings.candidateReportId, candidateReports.id))
    .where(and(...gradedConditions(), sql`${candidateReports.modelProvider} <> 'fixture'`));
  return rows;
}
