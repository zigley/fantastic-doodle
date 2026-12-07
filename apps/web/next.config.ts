import type { NextConfig } from "next";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { validateStartupEnv } from "./src/lib/validate-env";

/**
 * Inline env loading to avoid importing from @mrd/shared at config-load time.
 * Next.js does not load the repo-root `.env`. Dashboard auth requires
 * SESSION_SECRET from that file (or the host environment).
 */
function loadEnvForConfig(): void {
  try {
    let dir = process.cwd();
    // Find repo root
    while (dir !== dirname(dir)) {
      if (
        existsSync(join(dir, "pnpm-workspace.yaml")) &&
        existsSync(join(dir, "package.json"))
      ) {
        // Load .env if it exists
        const envPath = join(dir, ".env");
        if (existsSync(envPath)) {
          const text = readFileSync(envPath, "utf8");
          for (const line of text.split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith("#")) continue;
            const eq = trimmed.indexOf("=");
            if (eq <= 0) continue;
            const key = trimmed.slice(0, eq).trim();
            let value = trimmed.slice(eq + 1).trim();
            // Strip quotes
            if (
              (value.startsWith('"') && value.endsWith('"')) ||
              (value.startsWith("'") && value.endsWith("'"))
            ) {
              value = value.slice(1, -1);
            }
            if (process.env[key] === undefined) {
              process.env[key] = value;
            }
          }
        }
        return;
      }
      dir = dirname(dir);
    }
  } catch {
    // Fail silently - process.env from host/container still applies
  }
}

loadEnvForConfig();

// Validate critical environment variables before startup. A thrown error stops
// Next.js config loading when dashboard auth is on and SESSION_SECRET is unusable.
validateStartupEnv();

const nextConfig: NextConfig = {
  reactStrictMode: true,
  typescript: {
    ignoreBuildErrors: false,
  },
  transpilePackages: ["@mrd/shared"],
  webpack: (config) => {
    // Make .js imports resolve to .ts files for @mrd/shared
    // This allows Node ESM to keep .js extensions (required for compiled output)
    // while Next.js correctly resolves them to TypeScript source
    //
    // NOTE: Next.js 16 uses Turbopack by default, which ignores webpack config.
    // The package.json scripts include --webpack flag to ensure this config is used.
    config.resolve.extensionAlias = {
      ".js": [".js", ".ts"],
      ".jsx": [".jsx", ".tsx"],
    };
    return config;
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "2mb",
      allowedOrigins: [
        "localhost:3000",
        "127.0.0.1:3000",
      ],
    },
  },
};

export default nextConfig;
