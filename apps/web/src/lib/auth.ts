import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { isDashboardAuthDisabled, LOCAL_SESSION_USERNAME } from "./auth-mode";
import { loadDashboardEnv } from "./dashboard-env";
import {
  decodeSignedSession,
  encodeSignedSession,
  getSessionSecret,
  type SessionPayload,
} from "./session-token";

export type Session = SessionPayload;

const SESSION_COOKIE = "mrd_session";

export async function getSession(): Promise<Session | null> {
  loadDashboardEnv();

  if (isDashboardAuthDisabled()) {
    // Local single-user mode: no login page, no cookie required.
    return {
      username: LOCAL_SESSION_USERNAME,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    };
  }

  const secret = getSessionSecret();
  if (!secret) {
    return null;
  }

  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(SESSION_COOKIE);
  if (!sessionCookie) {
    return null;
  }

  return decodeSignedSession(sessionCookie.value, secret);
}

export async function requireAuth(): Promise<Session> {
  const session = await getSession();

  if (!session) {
    redirect("/login");
  }

  return session;
}

export async function createSession(username: string): Promise<void> {
  loadDashboardEnv();
  const secret = getSessionSecret();
  if (!secret) {
    throw new Error(
      "SESSION_SECRET must be set to at least 32 characters before issuing a session",
    );
  }

  const session: Session = {
    username,
    expiresAt: Date.now() + 24 * 60 * 60 * 1000, // 24 hours
  };

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, encodeSignedSession(session, secret), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 24 * 60 * 60, // 24 hours
    path: "/",
  });
}

export async function destroySession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
}
