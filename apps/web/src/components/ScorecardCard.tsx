"use client";

import Link from "next/link";
import { useState } from "react";
import type { ScorecardData } from "@/lib/api";
import { formatHitRateWithCi } from "@/lib/analytics-format";

function formatPct(value: number | null): string {
  if (value === null) return "—";
  return `${value >= 0 ? "+" : ""}${value.toFixed(1)}%`;
}

function formatHitRate(value: number | null): string {
  if (value === null) return "—";
  return `${value.toFixed(1)}%`;
}

type ScorecardWindow = 30 | 60;

/**
 * Scorecards are fetched on the server (dashboard page) and passed in, so the
 * browser never calls the API directly. null means that window failed to load.
 */
export function ScorecardCard({
  scorecards,
}: {
  scorecards: Record<ScorecardWindow, ScorecardData | null>;
}) {
  const [rollingDays, setRollingDays] = useState<ScorecardWindow>(30);
  const data = scorecards[rollingDays];

  if (data === null) {
    return (
      <div className="scorecard-card">
        <div className="scorecard-header">
          <div className="scorecard-title">
            <h3>Performance Scorecard</h3>
            <Link href="/dashboard/scorecard">By setup</Link>
          </div>
        </div>
        <div className="scorecard-body">
          <div className="scorecard-error">Scorecard could not be loaded.</div>
        </div>
      </div>
    );
  }

  if (data.overall.count === 0) {
    return (
      <div className="scorecard-card">
        <div className="scorecard-header">
          <div className="scorecard-title">
            <h3>Performance Scorecard</h3>
            <Link href="/dashboard/scorecard">By setup</Link>
          </div>
          <div className="scorecard-toggle">
            <button
              type="button"
              className={rollingDays === 30 ? "active" : ""}
              onClick={() => setRollingDays(30)}
            >
              30d
            </button>
            <button
              type="button"
              className={rollingDays === 60 ? "active" : ""}
              onClick={() => setRollingDays(60)}
            >
              60d
            </button>
          </div>
        </div>
        <div className="scorecard-body">
          <div className="scorecard-empty">
            No graded picks yet. Picks will be graded nightly at 11:00 PM MT.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="scorecard-card">
      <div className="scorecard-header">
        <div className="scorecard-title">
          <h3>Performance Scorecard</h3>
          <Link href="/dashboard/scorecard">By setup</Link>
        </div>
        <div className="scorecard-toggle">
          <button
            type="button"
            className={rollingDays === 30 ? "active" : ""}
            onClick={() => setRollingDays(30)}
          >
            30d
          </button>
          <button
            type="button"
            className={rollingDays === 60 ? "active" : ""}
            onClick={() => setRollingDays(60)}
          >
            60d
          </button>
        </div>
      </div>
      <div className="scorecard-body">
        <div className="scorecard-section">
          <h4>Overall ({data.overall.count} picks)</h4>
          <div className="scorecard-metrics">
            <div className="scorecard-metric">
              <span className="metric-label">Day 1 Hit Rate</span>
              <span className="metric-value">
                {formatHitRateWithCi(data.overall.day1HitRate, data.overall.count)}
              </span>
            </div>
            <div className="scorecard-metric">
              <span className="metric-label">Day 1 Avg Return</span>
              <span className="metric-value">{formatPct(data.overall.day1AvgReturn)}</span>
            </div>
            <div className="scorecard-metric">
              <span className="metric-label">Day 5 Hit Rate</span>
              <span className="metric-value">
                {formatHitRateWithCi(data.overall.day5HitRate, data.overall.day5Count)}
              </span>
            </div>
            <div className="scorecard-metric">
              <span className="metric-label">Day 5 Avg Return</span>
              <span className="metric-value">{formatPct(data.overall.day5AvgReturn)}</span>
            </div>
          </div>
          <p className="analytics-note">
            Ranges are 95% (Wilson). Counts here are graded rows, so repeat picks are included.{" "}
            <Link href="/dashboard/accuracy">Unique picks, sector ETF comparison</Link>
          </p>
        </div>

        {data.byCategory.length > 0 && (
          <div className="scorecard-section">
            <h4>By Category</h4>
            <div className="scorecard-breakdown">
              {data.byCategory.map((cat) => (
                <div key={cat.category} className="scorecard-breakdown-row">
                  <span className="breakdown-label">{cat.category} ({cat.count})</span>
                  <span className="breakdown-value">
                    {formatHitRate(cat.day1HitRate)} · {formatPct(cat.day1AvgReturn)} (1d) | {formatHitRate(cat.day5HitRate)} · {formatPct(cat.day5AvgReturn)} (5d)
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {data.bySetupType.length > 0 && (
          <div className="scorecard-section">
            <h4>By Setup Type (Top {data.bySetupType.length})</h4>
            <div className="scorecard-breakdown">
              {data.bySetupType.map((setup) => (
                <div key={setup.setupType} className="scorecard-breakdown-row">
                  <span className="breakdown-label">{setup.setupType} ({setup.count})</span>
                  <span className="breakdown-value">
                    {formatHitRate(setup.day1HitRate)} · {formatPct(setup.day1AvgReturn)} (1d) | {formatHitRate(setup.day5HitRate)} · {formatPct(setup.day5AvgReturn)} (5d)
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {data.byConfidenceBucket.length > 0 && (
          <div className="scorecard-section">
            <h4>By Confidence Bucket</h4>
            <div className="scorecard-breakdown">
              {data.byConfidenceBucket.map((bucket) => (
                <div key={bucket.bucket} className="scorecard-breakdown-row">
                  <span className="breakdown-label">{bucket.bucket} ({bucket.count})</span>
                  <span className="breakdown-value">
                    {formatHitRate(bucket.day1HitRate)} · {formatPct(bucket.day1AvgReturn)} (1d) | {formatHitRate(bucket.day5HitRate)} · {formatPct(bucket.day5AvgReturn)} (5d)
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
