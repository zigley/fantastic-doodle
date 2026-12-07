import type { FastifyInstance } from "fastify";
import type { z } from "zod";

/**
 * Fastify 5 rejects `Content-Type: application/json` with an empty body before
 * route handlers run. Dashboard analysis triggers used to send that shape.
 * Treat empty JSON as `{}` so omitted candidate_ids still means all-candidates.
 */
export function registerJsonBodyParser(app: FastifyInstance): void {
  app.addContentTypeParser(
    "application/json",
    { parseAs: "string" },
    (_request, body, done) => {
      const text = typeof body === "string" ? body.trim() : "";
      if (text.length === 0) {
        done(null, {});
        return;
      }
      try {
        done(null, JSON.parse(text) as unknown);
      } catch {
        const error = new Error("Invalid JSON payload") as Error & {
          statusCode: number;
        };
        error.statusCode = 400;
        done(error, undefined);
      }
    },
  );
}

export function parseOptionalJsonBody<T extends z.ZodTypeAny>(
  schema: T,
  body: unknown,
) {
  const payload = body === undefined || body === null ? {} : body;
  return schema.safeParse(payload);
}
