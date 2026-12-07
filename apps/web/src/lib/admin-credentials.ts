/**
 * Dashboard login secrets. `loadProjectEnv()` copies assigned `.env.example`
 * values into process.env when the key is missing, and `login()` used to fall
 * back to the same published password in source. Production must not accept
 * those placeholders.
 */
export const EXAMPLE_ADMIN_PASSWORD = "change-me-in-local-env-only";

export type AdminLogin = {
  username: string;
  password: string;
};

export function resolveAdminLogin(
  env: NodeJS.ProcessEnv = process.env,
): AdminLogin | null {
  const username = env.ADMIN_USERNAME?.trim() || "admin";
  const password = env.ADMIN_PASSWORD;
  if (typeof password !== "string" || password.length === 0) {
    return null;
  }
  if (env.NODE_ENV === "production" && password === EXAMPLE_ADMIN_PASSWORD) {
    return null;
  }
  return { username, password };
}
