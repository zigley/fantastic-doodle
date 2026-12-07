"use server";

import { denyIfUnauthenticated } from "@/lib/action-auth";
import { getSession } from "@/lib/auth";
import { postJsonToApi } from "@/lib/server-mutations";

type ActionResult = {
  success: boolean;
  message: string;
};

type CreateRunResult = ActionResult & {
  runId?: string;
};

type CreateRunParams = {
  sector?: string;
  session_window?: string;
};

type AlertPayload = {
  alert_type: string;
  severity: string;
  message: string;
  ticker?: string;
};

const DEFAULT_RUN_BODY = { sector: "Information Technology" };

export async function createResearchRunAction(
  params?: CreateRunParams,
): Promise<CreateRunResult> {
  const denied = denyIfUnauthenticated(await getSession());
  if (denied) {
    return denied;
  }

  const result = await postJsonToApi<{ id?: string }>(
    "/v1/research-runs",
    params ?? DEFAULT_RUN_BODY,
  );

  if (!result.success) {
    return { success: false, message: result.message };
  }

  const runId = result.data?.id;
  if (typeof runId !== "string" || runId.length === 0) {
    return {
      success: false,
      message: "API returned a research run without an id",
    };
  }

  return {
    success: true,
    message: "Research run created",
    runId,
  };
}

export async function createAlertAction(
  runId: string,
  alert: AlertPayload,
): Promise<ActionResult> {
  const denied = denyIfUnauthenticated(await getSession());
  if (denied) {
    return denied;
  }

  const result = await postJsonToApi<{ message?: string }>(
    `/v1/research-runs/${runId}/alerts`,
    alert,
  );

  if (!result.success) {
    return { success: false, message: result.message };
  }

  return {
    success: true,
    message: result.data?.message ?? "Alert queued successfully",
  };
}
