import { isDashboardAuthDisabled } from "./auth-mode";
import { EXAMPLE_SESSION_SECRET, getSessionSecret } from "./session-token";

/**
 * Validates required environment variables at startup.
 * Throws a clear error if critical configuration is missing or invalid.
 *
 * Call this during Next.js build/start before accepting requests.
 */
export function validateStartupEnv(): void {
  // Only validate SESSION_SECRET when auth is enabled
  if (isDashboardAuthDisabled()) {
    return; // Local single-user mode: no session cookie required
  }

  const secret = getSessionSecret();
  if (!secret) {
    const current = process.env.SESSION_SECRET;
    if (!current) {
      throw new Error(
        "FATAL: SESSION_SECRET must be set in .env to at least 32 characters.\n" +
          "Generate a secret: openssl rand -base64 32\n" +
          "Add it to your .env file: SESSION_SECRET=<generated-secret>"
      );
    }
    if (current === EXAMPLE_SESSION_SECRET) {
      throw new Error(
        "FATAL: SESSION_SECRET is still set to the .env.example placeholder.\n" +
          "This placeholder is published in the repository and cannot be used for session signing.\n" +
          "Generate a new secret: openssl rand -base64 32\n" +
          "Replace SESSION_SECRET in .env with the generated value."
      );
    }
    if (current.length < 32) {
      throw new Error(
        `FATAL: SESSION_SECRET must be at least 32 characters (current: ${current.length}).\n` +
          "Generate a secure secret: openssl rand -base64 32\n" +
          "Replace SESSION_SECRET in .env with the generated value."
      );
    }
  }
}
