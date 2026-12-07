#!/usr/bin/env bash
# Cloud Agent start phase: per-boot reconciliation. Idempotent and tolerant of
# restarts. Brings up Postgres + Redis and applies migrations so the API,
# `pnpm test`, and `pnpm db:migrate` work immediately.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

echo "==> Ensuring Docker daemon is running"
"$REPO_ROOT/.cursor/dockerd-up.sh"

echo "==> Starting Postgres + Redis (pnpm infra:up)"
pnpm infra:up

echo "==> Waiting for containers to become healthy"
for _ in $(seq 1 40); do
  pg="$(docker inspect --format '{{.State.Health.Status}}' mrd-postgres-1 2>/dev/null || echo missing)"
  rd="$(docker inspect --format '{{.State.Health.Status}}' mrd-redis-1 2>/dev/null || echo missing)"
  if [ "$pg" = "healthy" ] && [ "$rd" = "healthy" ]; then
    break
  fi
  sleep 3
done
echo "postgres=$pg redis=$rd"

echo "==> Applying database migrations (idempotent)"
pnpm db:migrate

echo "==> start complete"
