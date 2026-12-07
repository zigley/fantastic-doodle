"use client";

import { useState } from "react";
import { createAlertAction } from "../actions";

type NotifyButtonProps = {
  runId: string;
};

function notifyButtonLabel(loading: boolean, success: boolean): string {
  if (loading) {
    return "Sending...";
  }
  if (success) {
    return "✓ Sent";
  }
  return "Notify";
}

export function NotifyButton({ runId }: NotifyButtonProps) {
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleNotify(): Promise<void> {
    setLoading(true);
    setError(null);
    setSuccess(false);

    try {
      const result = await createAlertAction(runId, {
        alert_type: "research_complete",
        severity: "info",
        message: `Research run ${runId} completed successfully`,
      });
      if (!result.success) {
        setError(result.message);
        return;
      }
      setSuccess(true);
      setTimeout(() => setSuccess(false), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send alert");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
      <button
        onClick={handleNotify}
        disabled={loading || success}
        className="button button-primary"
        style={{ minWidth: "120px" }}
      >
        {notifyButtonLabel(loading, success)}
      </button>

      {error && (
        <div
          style={{
            color: "#d32f2f",
            fontSize: "14px",
            padding: "8px 12px",
            backgroundColor: "#ffebee",
            borderRadius: "4px",
          }}
        >
          {error}
        </div>
      )}

      {success && (
        <div
          style={{
            color: "#2e7d32",
            fontSize: "14px",
            padding: "8px 12px",
            backgroundColor: "#e8f5e9",
            borderRadius: "4px",
          }}
        >
          Alert queued successfully
        </div>
      )}
    </div>
  );
}
