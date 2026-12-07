import { getAppConfig, loadProjectEnv } from "@mrd/shared";
import { buildApp } from "./app.js";

async function main(): Promise<void> {
  loadProjectEnv();
  const config = getAppConfig();
  const app = await buildApp(config);
  await app.listen({ host: config.apiHost, port: config.apiPort });
  app.log.info(
    { host: config.apiHost, port: config.apiPort },
    "API listening (research-only, no execution)",
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
