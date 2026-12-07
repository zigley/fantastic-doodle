"use server";

import { redirect } from "next/navigation";
import { resolveAdminLogin } from "@/lib/admin-credentials";
import { createSession, destroySession, getSession } from "@/lib/auth";
import { isDashboardAuthDisabled } from "@/lib/auth-mode";
import { loadDashboardEnv } from "@/lib/dashboard-env";

export async function login(username: string, password: string) {
  loadDashboardEnv();
  if (isDashboardAuthDisabled()) {
    redirect("/dashboard");
  }

  const credentials = resolveAdminLogin();
  if (
    credentials &&
    username === credentials.username &&
    password === credentials.password
  ) {
    await createSession(username);
    // Redirect after setting session cookie so Set-Cookie header is sent
    redirect("/dashboard");
  }

  return { success: false, error: "Invalid credentials" };
}

export async function logout() {
  loadDashboardEnv();
  if (isDashboardAuthDisabled()) {
    redirect("/dashboard");
  }
  await destroySession();
  redirect("/login");
}

export async function checkAuth() {
  const session = await getSession();
  return { authenticated: !!session, username: session?.username };
}
