/**
 * Scorecard statistics API - returns hit rates and average returns
 * broken down by category, setup type, and confidence bucket.
 */

import { getPickGradingStats, listTopGradedSetupTypes } from "@mrd/db";

export type ScorecardStats = {
  overall: {
    count: number;
    /** Graded rows that have a day-5 exit, so the day-5 rate can show its own interval. */
    day5Count: number;
    day1HitRate: number | null;
    day1AvgReturn: number | null;
    day5HitRate: number | null;
    day5AvgReturn: number | null;
  };
  byDirection: Array<{
    direction: string;
    count: number;
    day1HitRate: number | null;
    day1AvgReturn: number | null;
    day5HitRate: number | null;
    day5AvgReturn: number | null;
  }>;
  byCategory: Array<{
    category: string;
    count: number;
    day1HitRate: number | null;
    day1AvgReturn: number | null;
    day5HitRate: number | null;
    day5AvgReturn: number | null;
  }>;
  bySetupType: Array<{
    setupType: string;
    count: number;
    day1HitRate: number | null;
    day1AvgReturn: number | null;
    day5HitRate: number | null;
    day5AvgReturn: number | null;
  }>;
  byConfidenceBucket: Array<{
    bucket: string;
    minConfidence: number;
    maxConfidence: number;
    count: number;
    day1HitRate: number | null;
    day1AvgReturn: number | null;
    day5HitRate: number | null;
    day5AvgReturn: number | null;
  }>;
};

export async function getScorecard(rollingDays: number = 60): Promise<ScorecardStats> {
  // Overall stats
  const overall = await getPickGradingStats({ rollingDays });

  // By direction
  const directions = ["long", "short"];
  const byDirection = await Promise.all(
    directions.map(async (direction) => {
      const stats = await getPickGradingStats({ rollingDays, direction });
      return {
        direction,
        count: stats?.count ?? 0,
        day1HitRate: stats?.day1HitRate ?? null,
        day1AvgReturn: stats?.day1AvgReturn ?? null,
        day5HitRate: stats?.day5HitRate ?? null,
        day5AvgReturn: stats?.day5AvgReturn ?? null,
      };
    }),
  );

  // By category (direction is what we call "category" in the UI)
  const byCategory = byDirection.map(d => ({
    category: d.direction === "long" ? "Long" : "Short",
    count: d.count,
    day1HitRate: d.day1HitRate,
    day1AvgReturn: d.day1AvgReturn,
    day5HitRate: d.day5HitRate,
    day5AvgReturn: d.day5AvgReturn,
  }));

  // By setup type - get top setup types from database
  const setupTypeRows = await listTopGradedSetupTypes({ rollingDays, limit: 10 });
  
  const bySetupType = await Promise.all(
    setupTypeRows.map(async ({ setupType }) => {
      const stats = await getPickGradingStats({ rollingDays, setupType });
      return {
        setupType,
        count: stats?.count ?? 0,
        day1HitRate: stats?.day1HitRate ?? null,
        day1AvgReturn: stats?.day1AvgReturn ?? null,
        day5HitRate: stats?.day5HitRate ?? null,
        day5AvgReturn: stats?.day5AvgReturn ?? null,
      };
    }),
  );

  // By confidence bucket
  const confidenceBuckets = [
    { bucket: "<60", minConfidence: 0, maxConfidence: 59 },
    { bucket: "60-74", minConfidence: 60, maxConfidence: 74 },
    { bucket: "75+", minConfidence: 75, maxConfidence: 100 },
  ];

  const byConfidenceBucket = await Promise.all(
    confidenceBuckets.map(async ({ bucket, minConfidence, maxConfidence }) => {
      const stats = await getPickGradingStats({
        rollingDays,
        minConfidence,
        maxConfidence,
      });
      return {
        bucket,
        minConfidence,
        maxConfidence,
        count: stats?.count ?? 0,
        day1HitRate: stats?.day1HitRate ?? null,
        day1AvgReturn: stats?.day1AvgReturn ?? null,
        day5HitRate: stats?.day5HitRate ?? null,
        day5AvgReturn: stats?.day5AvgReturn ?? null,
      };
    }),
  );

  return {
    overall: {
      count: overall?.count ?? 0,
      day5Count: overall?.day5Count ?? 0,
      day1HitRate: overall?.day1HitRate ?? null,
      day1AvgReturn: overall?.day1AvgReturn ?? null,
      day5HitRate: overall?.day5HitRate ?? null,
      day5AvgReturn: overall?.day5AvgReturn ?? null,
    },
    byDirection: byDirection.filter((d) => d.count > 0),
    byCategory: byCategory.filter((c) => c.count > 0),
    bySetupType: bySetupType.filter((s) => s.count > 0),
    byConfidenceBucket: byConfidenceBucket.filter((b) => b.count > 0),
  };
}
