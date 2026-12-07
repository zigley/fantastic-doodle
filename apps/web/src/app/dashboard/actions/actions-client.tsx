"use client";

import { useState } from "react";
import {
  triggerSectorScout,
  triggerVerifyCatalyst,
  triggerFundamental,
  triggerTechnical,
  triggerRisk,
  triggerOrchestrator,
} from "./actions";

type ActionStatus = {
  type: string;
  status: "idle" | "loading" | "success" | "error";
  message?: string;
  jobId?: string;
};

type ActionsClientProps = {
  runId: string;
};

export function ActionsClient({ runId }: ActionsClientProps) {
  const [actions, setActions] = useState<Record<string, ActionStatus>>({});

  const handleAction = async (
    actionType: string,
    actionFn: () => Promise<{ success: boolean; message: string; jobId?: string }>
  ) => {
    setActions((prev) => ({
      ...prev,
      [actionType]: { type: actionType, status: "loading" },
    }));

    try {
      const result = await actionFn();
      
      setActions((prev) => ({
        ...prev,
        [actionType]: {
          type: actionType,
          status: result.success ? "success" : "error",
          message: result.message,
          jobId: result.jobId,
        },
      }));
    } catch (error) {
      setActions((prev) => ({
        ...prev,
        [actionType]: {
          type: actionType,
          status: "error",
          message: error instanceof Error ? error.message : "Unknown error",
        },
      }));
    }
  };

  const ActionButton = ({
    title,
    description,
    actionType,
    actionFn,
    variant = "primary",
  }: {
    title: string;
    description: string;
    actionType: string;
    actionFn: () => Promise<{ success: boolean; message: string; jobId?: string }>;
    variant?: "primary" | "secondary" | "danger";
  }) => {
    const status = actions[actionType];
    const isLoading = status?.status === "loading";

    return (
      <div className="card">
        <h3 style={{ fontSize: "16px", marginBottom: "8px" }}>{title}</h3>
        <p style={{ color: "#666", fontSize: "14px", marginBottom: "16px" }}>
          {description}
        </p>
        
        <button
          className={`button ${variant === "secondary" ? "button-secondary" : variant === "danger" ? "button-danger" : ""}`}
          onClick={() => handleAction(actionType, actionFn)}
          disabled={isLoading}
        >
          {isLoading ? "Enqueueing..." : `Enqueue ${title}`}
        </button>
        
        {status && status.status !== "idle" && status.status !== "loading" && (
          <div
            className={`alert ${status.status === "success" ? "alert-success" : "alert-error"}`}
            style={{ marginTop: "12px" }}
          >
            {status.message}
            {status.jobId && (
              <div style={{ marginTop: "4px", fontSize: "12px", fontFamily: "monospace" }}>
                Job ID: {status.jobId}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="card">
        <h2>Research Actions</h2>
        
        <div className="alert alert-warning">
          <strong>Research-Only Mode:</strong> These actions will only enqueue research jobs in BullMQ.
          No trade execution or live brokerage actions will occur. External alerts are disabled.
        </div>

        <div style={{ marginTop: "12px", padding: "12px", backgroundColor: "#f5f5f5", borderRadius: "4px" }}>
          <div style={{ fontSize: "13px", color: "#666" }}>
            <strong>Current Run ID:</strong>
            <div style={{ fontFamily: "monospace", fontSize: "12px", marginTop: "4px" }}>
              {runId}
            </div>
          </div>
        </div>
      </div>

      <div className="grid">
        <ActionButton
          title="Sector Scout"
          description="Run sector scout to identify upside and downside candidates"
          actionType="sector-scout"
          actionFn={() => triggerSectorScout(runId)}
        />
        
        <ActionButton
          title="Verify Catalyst"
          description="Verify catalyst for identified candidates"
          actionType="verify-catalyst"
          actionFn={() => triggerVerifyCatalyst(runId)}
        />
        
        <ActionButton
          title="Fundamental Analysis"
          description="Run fundamental analysis on verified candidates"
          actionType="fundamental"
          actionFn={() => triggerFundamental(runId)}
        />
        
        <ActionButton
          title="Technical Analysis"
          description="Run technical analysis and generate trade plans"
          actionType="technical"
          actionFn={() => triggerTechnical(runId)}
        />
        
        <ActionButton
          title="Risk Assessment"
          description="Assess downside risk for candidates"
          actionType="risk"
          actionFn={() => triggerRisk(runId)}
        />
        
        <ActionButton
          title="Orchestrator"
          description="Run orchestrator to classify and rank trade plans"
          actionType="orchestrator"
          actionFn={() => triggerOrchestrator(runId)}
        />
      </div>

      <div className="card">
        <h3 style={{ fontSize: "16px", marginBottom: "12px", color: "#d32f2f" }}>
          ⚠️ No Execution Actions
        </h3>
        <p style={{ color: "#666", fontSize: "14px" }}>
          Trade execution is not implemented in this phase. The system is research-only and paper-trading-only.
          No orders will be placed with any broker, and no real money will be at risk.
        </p>
      </div>
    </>
  );
}
