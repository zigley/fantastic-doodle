export const UNAUTHENTICATED_MUTATION_MESSAGE = "Not authenticated";

export type DeniedMutation = {
  success: false;
  message: typeof UNAUTHENTICATED_MUTATION_MESSAGE;
};

/**
 * Layout `requireAuth()` only runs on RSC GETs. Next.js Server Actions are
 * separate POSTs and must deny unauthenticated callers themselves, otherwise
 * anyone who can reach the web origin can enqueue research jobs/alerts.
 */
export function denyIfUnauthenticated(
  session: { username: string; expiresAt: number } | null,
): DeniedMutation | null {
  if (session === null) {
    return { success: false, message: UNAUTHENTICATED_MUTATION_MESSAGE };
  }
  return null;
}
