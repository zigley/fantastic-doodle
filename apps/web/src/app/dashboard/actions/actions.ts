"use server";

import { denyIfUnauthenticated } from "@/lib/action-auth";
import { getResearchRunById } from "@/lib/api";
import { getSession } from "@/lib/auth";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:3001";

type ActionResult = {
  success: boolean;
  message: string;
  jobId?: string;
};

async function postToApi(endpoint: string, body?: object): Promise<ActionResult> {
  const denied = denyIfUnauthenticated(await getSession());
  if (denied) {
    return denied;
  }

  try {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      // Always send a JSON object. Fastify 5 rejects Content-Type application/json
      // with an empty body, which broke every Actions-page analysis trigger.
      body: JSON.stringify(body ?? {}),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ 
        error: { message: response.statusText } 
      }));
      return {
        success: false,
        message: error.error?.message || `API error: ${response.status}`,
      };
    }

    const data = await response.json();
    return {
      success: true,
      message: data.message || "Job enqueued successfully",
      jobId: data.job_id,
    };
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Unknown error",
    };
  }
}

export async function triggerSectorScout(runId: string): Promise<ActionResult> {
  const denied = denyIfUnauthenticated(await getSession());
  if (denied) {
    return denied;
  }

  // Fetch the run to get its sector
  const run = await getResearchRunById(runId);
  const sector = run?.sector || "Information Technology";
  
  return postToApi(`/v1/research-runs/${runId}/sector-scout`, {
    sector,
    direction: "long",
    max_candidates: 10,
  });
}

export async function triggerVerifyCatalyst(
  runId: string,
  candidateIds?: string[]
): Promise<ActionResult> {
  return postToApi(`/v1/research-runs/${runId}/verify-catalyst`, 
    candidateIds ? { candidate_ids: candidateIds } : undefined
  );
}

export async function triggerFundamental(
  runId: string,
  candidateIds?: string[]
): Promise<ActionResult> {
  return postToApi(`/v1/research-runs/${runId}/fundamental`,
    candidateIds ? { candidate_ids: candidateIds } : undefined
  );
}

export async function triggerTechnical(
  runId: string,
  candidateIds?: string[]
): Promise<ActionResult> {
  return postToApi(`/v1/research-runs/${runId}/technical`,
    candidateIds ? { candidate_ids: candidateIds } : undefined
  );
}

export async function triggerRisk(
  runId: string,
  candidateIds?: string[]
): Promise<ActionResult> {
  return postToApi(`/v1/research-runs/${runId}/risk`,
    candidateIds ? { candidate_ids: candidateIds } : undefined
  );
}

export async function triggerOrchestrator(runId: string): Promise<ActionResult> {
  return postToApi(`/v1/research-runs/${runId}/orchestrator`);
}
