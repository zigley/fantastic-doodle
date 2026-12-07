"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { EdgeBadge } from "@/components/EdgeBadge";
import type { SetupScorecardRow } from "@/lib/api";
import {
  directionChipClass,
  formatDirectionLabel,
  formatHitRate,
  formatSetupLabel,
  formatSignedPct,
  returnClass,
  setupPicksHref,
} from "@/lib/analytics-format";

type SortKey =
  | "setup_type"
  | "direction"
  | "count"
  | "day1_hit_rate"
  | "day1_avg_return"
  | "day1_best"
  | "day1_worst"
  | "day5_hit_rate"
  | "day5_avg_return"
  | "day5_best"
  | "day5_worst"
  | "edge_score";

const COLUMNS: Array<{ key: SortKey; label: string }> = [
  { key: "setup_type", label: "Setup" },
  { key: "direction", label: "Direction" },
  { key: "count", label: "Graded" },
  { key: "day1_hit_rate", label: "D1 hit" },
  { key: "day1_avg_return", label: "D1 avg" },
  { key: "day1_best", label: "D1 best" },
  { key: "day1_worst", label: "D1 worst" },
  { key: "day5_hit_rate", label: "D5 hit" },
  { key: "day5_avg_return", label: "D5 avg" },
  { key: "day5_best", label: "D5 best" },
  { key: "day5_worst", label: "D5 worst" },
  { key: "edge_score", label: "Edge" },
];

function compareValues(
  left: SetupScorecardRow,
  right: SetupScorecardRow,
  key: SortKey,
  sortDir: "asc" | "desc",
): number {
  const leftValue = left[key];
  const rightValue = right[key];
  if (typeof leftValue === "string" && typeof rightValue === "string") {
    const delta = leftValue.localeCompare(rightValue);
    return sortDir === "asc" ? delta : -delta;
  }
  const leftNumber = typeof leftValue === "number" ? leftValue : null;
  const rightNumber = typeof rightValue === "number" ? rightValue : null;
  if (leftNumber === null && rightNumber === null) {
    return 0;
  }
  if (leftNumber === null) {
    return 1;
  }
  if (rightNumber === null) {
    return -1;
  }
  const delta = leftNumber - rightNumber;
  return sortDir === "asc" ? delta : -delta;
}

function rowClass(posture: SetupScorecardRow["edge_posture"]): string {
  switch (posture) {
    case "edge":
      return "setup-row setup-row-edge";
    case "weak":
      return "setup-row setup-row-weak";
    case "flat":
      return "setup-row";
    case "thin":
      return "setup-row setup-row-thin";
    default: {
      const unexpected: never = posture;
      return unexpected;
    }
  }
}

export function SetupScorecardTable({
  rows,
  rollingDays,
}: {
  rows: SetupScorecardRow[];
  rollingDays: number | null;
}) {
  const [sortKey, setSortKey] = useState<SortKey>("edge_score");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const sorted = useMemo(() => {
    const copy = [...rows];
    copy.sort((left, right) => {
      const directed = compareValues(left, right, sortKey, sortDir);
      if (directed !== 0) {
        return directed;
      }
      return right.count - left.count;
    });
    return copy;
  }, [rows, sortDir, sortKey]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((current) => (current === "asc" ? "desc" : "asc"));
      return;
    }
    setSortKey(key);
    setSortDir(key === "setup_type" || key === "direction" ? "asc" : "desc");
  }

  return (
    <div className="table-scroll">
      <table className="table setup-table">
        <thead>
          <tr>
            {COLUMNS.map((column) => {
              const active = sortKey === column.key;
              return (
                <th key={column.key} aria-sort={active ? (sortDir === "asc" ? "ascending" : "descending") : "none"}>
                  <button type="button" className="sort-button" onClick={() => toggleSort(column.key)}>
                    {column.label}
                    {active ? (sortDir === "asc" ? " ↑" : " ↓") : ""}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => (
            <tr key={`${row.setup_type}:${row.direction}`} className={rowClass(row.edge_posture)}>
              <td>
                <Link
                  href={setupPicksHref(row.setup_type, row.direction, rollingDays)}
                  className="setup-link"
                >
                  {formatSetupLabel(row.setup_type)}
                </Link>
              </td>
              <td>
                <span className={`side-chip ${directionChipClass(row.direction)}`}>
                  {formatDirectionLabel(row.direction)}
                </span>
              </td>
              <td>{row.count}</td>
              <td>{formatHitRate(row.day1_hit_rate)}</td>
              <td className={returnClass(row.day1_avg_return)}>{formatSignedPct(row.day1_avg_return)}</td>
              <td className={returnClass(row.day1_best)}>{formatSignedPct(row.day1_best)}</td>
              <td className={returnClass(row.day1_worst)}>{formatSignedPct(row.day1_worst)}</td>
              <td>{formatHitRate(row.day5_hit_rate)}</td>
              <td className={returnClass(row.day5_avg_return)}>{formatSignedPct(row.day5_avg_return)}</td>
              <td className={returnClass(row.day5_best)}>{formatSignedPct(row.day5_best)}</td>
              <td className={returnClass(row.day5_worst)}>{formatSignedPct(row.day5_worst)}</td>
              <td>
                <EdgeBadge score={row.edge_score} posture={row.edge_posture} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
