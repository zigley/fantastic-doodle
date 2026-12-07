import { describe, expect, it } from "vitest";
import { buildApp } from "../apps/api/src/app.js";
import { getAppConfig, type AppConfig } from "../packages/shared/src/index.js";

function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return { ...getAppConfig(), logLevel: "silent", ...overrides };
}

describe("API CORS vs dashboard origin", () => {
  it("does not grant the Next.js origin access on preflight (browser mutations must not call the API directly)", async () => {
    const app = await buildApp(testConfig());
    const response = await app.inject({
      method: "OPTIONS",
      url: "/v1/research-runs",
      headers: {
        origin: "http://localhost:3000",
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type",
      },
    });

    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
    await app.close();
  });
});
