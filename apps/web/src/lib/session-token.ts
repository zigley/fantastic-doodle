import { createHmac, timingSafeEqual } from "node:crypto";

export type SessionPayload = {
  username: string;
  expiresAt: number;
};

const MIN_SECRET_LENGTH = 32;

/** Published in `.env.example`. Anyone who can read the repo can forge cookies. */
export const EXAMPLE_SESSION_SECRET = "replace-with-at-least-32-random-bytes";

export function getSessionSecret(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const secret = env.SESSION_SECRET;
  if (typeof secret !== "string" || secret.length < MIN_SECRET_LENGTH) {
    return null;
  }
  if (env.NODE_ENV === "production" && secret === EXAMPLE_SESSION_SECRET) {
    return null;
  }
  return secret;
}

export function encodeSignedSession(
  session: SessionPayload,
  secret: string,
): string {
  const payload = Buffer.from(JSON.stringify(session), "utf8").toString(
    "base64url",
  );
  return `${payload}.${hmac(payload, secret)}`;
}

export function decodeSignedSession(
  token: string,
  secret: string,
  nowMs: number = Date.now(),
): SessionPayload | null {
  const separator = token.lastIndexOf(".");
  if (separator <= 0 || separator === token.length - 1) {
    return null;
  }

  const payload = token.slice(0, separator);
  const signature = token.slice(separator + 1);
  if (!hmacEqual(signature, hmac(payload, secret))) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    );
    if (!isSessionPayload(parsed)) {
      return null;
    }
    if (nowMs > parsed.expiresAt) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function hmac(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function hmacEqual(left: string, right: string): boolean {
  const leftBuf = Buffer.from(left);
  const rightBuf = Buffer.from(right);
  if (leftBuf.length !== rightBuf.length) {
    return false;
  }
  return timingSafeEqual(leftBuf, rightBuf);
}

function isSessionPayload(value: unknown): value is SessionPayload {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.username === "string" &&
    record.username.length > 0 &&
    typeof record.expiresAt === "number" &&
    Number.isFinite(record.expiresAt)
  );
}
