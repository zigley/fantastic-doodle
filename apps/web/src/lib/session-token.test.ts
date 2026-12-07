import { describe, expect, it } from "vitest";
import {
  EXAMPLE_SESSION_SECRET,
  decodeSignedSession,
  encodeSignedSession,
  getSessionSecret,
} from "./session-token.js";

const SECRET = EXAMPLE_SESSION_SECRET;
const OTHER_SECRET = "a-different-secret-of-at-least-32b";

describe("getSessionSecret", () => {
  it("rejects missing or short secrets", () => {
    expect(getSessionSecret({})).toBeNull();
    expect(getSessionSecret({ SESSION_SECRET: "short" })).toBeNull();
  });

  it("accepts secrets of at least 32 characters outside production", () => {
    expect(getSessionSecret({ SESSION_SECRET: SECRET })).toBe(SECRET);
    expect(
      getSessionSecret({ SESSION_SECRET: SECRET, NODE_ENV: "development" }),
    ).toBe(SECRET);
  });

  it("rejects the published .env.example secret in production", () => {
    expect(
      getSessionSecret({ SESSION_SECRET: SECRET, NODE_ENV: "production" }),
    ).toBeNull();
  });

  it("accepts a non-example secret in production", () => {
    expect(
      getSessionSecret({
        SESSION_SECRET: OTHER_SECRET,
        NODE_ENV: "production",
      }),
    ).toBe(OTHER_SECRET);
  });
});

describe("signed session tokens", () => {
  const session = {
    username: "admin",
    expiresAt: Date.parse("2026-09-16T00:00:00.000Z"),
  };
  const nowMs = Date.parse("2026-09-15T12:00:00.000Z");

  it("round-trips a valid session", () => {
    const token = encodeSignedSession(session, SECRET);
    expect(decodeSignedSession(token, SECRET, nowMs)).toEqual(session);
  });

  it("rejects the unsigned JSON cookie that previously granted dashboard access", () => {
    const forged = JSON.stringify({
      username: "admin",
      expiresAt: Date.parse("2099-01-01T00:00:00.000Z"),
    });
    expect(decodeSignedSession(forged, SECRET, nowMs)).toBeNull();
  });

  it("rejects a tampered payload with a valid-looking signature separator", () => {
    const token = encodeSignedSession(session, SECRET);
    const [, signature] = token.split(".");
    const tamperedPayload = Buffer.from(
      JSON.stringify({ username: "attacker", expiresAt: session.expiresAt }),
      "utf8",
    ).toString("base64url");
    expect(
      decodeSignedSession(`${tamperedPayload}.${signature}`, SECRET, nowMs),
    ).toBeNull();
  });

  it("rejects a token signed with a different secret", () => {
    const token = encodeSignedSession(session, OTHER_SECRET);
    expect(decodeSignedSession(token, SECRET, nowMs)).toBeNull();
  });

  it("rejects an expired session", () => {
    const token = encodeSignedSession(session, SECRET);
    expect(
      decodeSignedSession(token, SECRET, session.expiresAt + 1),
    ).toBeNull();
  });
});
