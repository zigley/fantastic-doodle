"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createResearchRunAction } from "./actions";

const CREATE_FAILED = "Failed to create research run";

/** Canonical research universes shown in the New Run UI. */
const SECTOR_OPTIONS = [
  "Information Technology",
  "Health Care",
  "Energy",
  "Financials",
  "Industrials",
  "Consumer Discretionary",
  "Small Cap",
  "OTC",
] as const;

export function NewRunButton() {
  const router = useRouter();
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sector, setSector] = useState<(typeof SECTOR_OPTIONS)[number]>(
    "Information Technology",
  );

  async function handleCreateRun(): Promise<void> {
    setIsCreating(true);
    setError(null);

    try {
      const result = await createResearchRunAction({
        sector,
      });

      if (!result.success || !result.runId) {
        setError(result.message || CREATE_FAILED);
        setIsCreating(false);
        return;
      }

      router.push(`/dashboard/runs/${result.runId}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : CREATE_FAILED);
      setIsCreating(false);
    }
  }

  return (
    <div>
      <div style={{ display: "flex", gap: "12px", alignItems: "center", marginBottom: "12px", flexWrap: "wrap" }}>
        <label style={{ fontSize: "14px" }}>
          Sector{" "}
          <select
            value={sector}
            onChange={(e) => setSector(e.target.value as (typeof SECTOR_OPTIONS)[number])}
            disabled={isCreating}
            style={{ marginLeft: "8px", padding: "6px 8px" }}
          >
            {SECTOR_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <button
          onClick={handleCreateRun}
          disabled={isCreating}
          className="button"
        >
          {isCreating ? "Creating..." : "New Research Run"}
        </button>
      </div>

      {error && (
        <div
          style={{
            marginTop: "10px",
            padding: "10px",
            backgroundColor: "#fee",
            color: "#c00",
            borderRadius: "4px",
            fontSize: "14px",
          }}
        >
          {error}
        </div>
      )}
    </div>
  );
}