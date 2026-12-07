import { loadProjectEnv } from "@mrd/shared";

/**
 * Next.js does not load the repo-root `.env`. Dashboard auth requires
 * SESSION_SECRET from that file (or the host environment). Missing workspace
 * markers (standalone traces) must not crash login; fail closed later if the
 * secret is still absent.
 */
export function loadDashboardEnv(): void {
  try {
    loadProjectEnv();
  } catch {
    // process.env from the host / container still applies
  }
}
