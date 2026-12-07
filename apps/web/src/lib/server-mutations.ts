export const DEFAULT_WEB_ORIGIN = "http://localhost:3000";
export const DEFAULT_API_BASE_URL = "http://127.0.0.1:3001";

export function resolveApiBaseUrl(
  env: NodeJS.ProcessEnv = process.env,
): string {
  return env.NEXT_PUBLIC_API_BASE_URL || DEFAULT_API_BASE_URL;
}

/**
 * Browser fetches from the Next.js origin to the Fastify API are cross-origin
 * under the default ports (3000 vs 3001). Fastify has no CORS plugin, so those
 * calls fail the preflight. Mutations must run as server actions instead.
 */
export function isCrossOriginBrowserCall(
  webOrigin: string,
  apiBaseUrl: string,
): boolean {
  try {
    return new URL(webOrigin).origin !== new URL(apiBaseUrl).origin;
  } catch {
    return true;
  }
}

export function buildMutationInit(body: object): RequestInit {
  return {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  };
}

export function buildDeleteInit(body: object): RequestInit {
  return {
    method: "DELETE",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  };
}

export type ServerMutationResult<T> =
  | { success: true; message: string; data?: T }
  | { success: false; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readErrorMessage(payload: unknown, fallback: string): string {
  if (!isRecord(payload) || !isRecord(payload.error)) {
    return fallback;
  }

  const message = payload.error.message;
  if (typeof message === "string" && message.length > 0) {
    return message;
  }

  return fallback;
}

/**
 * POST JSON from the Next.js server (no CORS). Always sends a JSON body so
 * Fastify 5 does not reject `Content-Type: application/json` with an empty
 * payload.
 */
async function sendJsonToApi<T>(
  endpoint: string,
  init: RequestInit,
): Promise<ServerMutationResult<T>> {
  const url = `${resolveApiBaseUrl()}${endpoint}`;

  try {
    const response = await fetch(url, init);
    const payload: unknown = await response.json().catch(() => null);

    if (!response.ok) {
      return {
        success: false,
        message: readErrorMessage(payload, `API error: ${response.status}`),
      };
    }

    // Unvalidated provider boundary: callers narrow `data` themselves.
    return {
      success: true,
      message: "Request succeeded",
      data: payload as T,
    };
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Unknown error",
    };
  }
}

export async function postJsonToApi<T>(
  endpoint: string,
  body: object,
): Promise<ServerMutationResult<T>> {
  return sendJsonToApi<T>(endpoint, buildMutationInit(body));
}

export async function deleteJsonToApi<T>(
  endpoint: string,
  body: object,
): Promise<ServerMutationResult<T>> {
  return sendJsonToApi<T>(endpoint, buildDeleteInit(body));
}
