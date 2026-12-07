export const SCHEDULED_RUN_PLACEHOLDER = "__PLACEHOLDER__" as const;

export interface BindScheduledRunIdInput {
  researchRunId: string;
  createRun: () => Promise<{ id: string }>;
  persistJobRunId: (runId: string) => Promise<void>;
}

export interface BoundScheduledRun {
  runId: string;
  createdFromPlaceholder: boolean;
}

export function isScheduledRunPlaceholder(researchRunId: string): boolean {
  return researchRunId === SCHEDULED_RUN_PLACEHOLDER;
}

/**
 * After persist, retries carry a real UUID so `createdFromPlaceholder` is false.
 * `boundFromPlaceholder` is written onto the job in the same updateData call.
 */
export function isScheduledScoutOrigin(input: {
  createdFromPlaceholder: boolean;
  boundFromPlaceholder?: boolean;
}): boolean {
  return input.createdFromPlaceholder || input.boundFromPlaceholder === true;
}

/**
 * Scheduled scout jobs enqueue `researchRunId: "__PLACEHOLDER__"` and create
 * the run at process time. Mutating the in-memory payload is not enough:
 * BullMQ retries replay the original job data, so a failed first attempt
 * would insert a second run and leave the first stuck in "running".
 *
 * Persist the created id onto the job before doing any scout work.
 * Callers that need the id if persist fails should capture it inside createRun.
 */
export async function bindScheduledRunId(
  input: BindScheduledRunIdInput,
): Promise<BoundScheduledRun> {
  if (!isScheduledRunPlaceholder(input.researchRunId)) {
    return { runId: input.researchRunId, createdFromPlaceholder: false };
  }

  const created = await input.createRun();
  await input.persistJobRunId(created.id);
  return { runId: created.id, createdFromPlaceholder: true };
}
