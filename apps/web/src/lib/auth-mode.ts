/**
 * Local single-user mode: when dashboard auth is disabled, the login page is
 * removed (redirects to "/"), the dashboard renders without a session cookie,
 * and server actions run as a synthetic local session.
 *
 * SAFETY: only use this while web/api bind to 127.0.0.1 (see apps/web
 * package.json `--hostname 127.0.0.1` and API_HOST). Set
 * DASHBOARD_AUTH_DISABLED=false to restore the login page before any network
 * exposure.
 *
 * Resolution: an explicit DASHBOARD_AUTH_DISABLED value wins; when unset,
 * auth is disabled for local/dev and enabled for NODE_ENV=production.
 * `.env.example` must not assign this flag — `loadProjectEnv()` fills missing
 * keys from that file, which would otherwise disable production login.
 */
export const LOCAL_SESSION_USERNAME = "local";

const TRUE_VALUES = new Set(["true", "1", "yes", "on"]);
const FALSE_VALUES = new Set(["false", "0", "no", "off"]);

export function isDashboardAuthDisabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const raw = env.DASHBOARD_AUTH_DISABLED?.trim().toLowerCase();
  if (raw && TRUE_VALUES.has(raw)) return true;
  if (raw && FALSE_VALUES.has(raw)) return false;
  return env.NODE_ENV !== "production";
}
