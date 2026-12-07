#!/usr/bin/env bash
# Wait until Postgres and Redis healthchecks pass (dev profile).
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
COMPOSE_FILE="${ROOT_DIR}/infra/docker-compose.yml"
DEV_FILE="${ROOT_DIR}/infra/docker-compose.dev.yml"
TRIES="${1:-30}"

for i in $(seq 1 "${TRIES}"); do
  pg_state="$(docker compose -f "${COMPOSE_FILE}" -f "${DEV_FILE}" --profile dev ps --format json postgres 2>/dev/null || true)"
  rd_state="$(docker compose -f "${COMPOSE_FILE}" -f "${DEV_FILE}" --profile dev ps --format json redis 2>/dev/null || true)"
  if echo "${pg_state}" | grep -q '"Health":"healthy"' && echo "${rd_state}" | grep -q '"Health":"healthy"'; then
    echo "postgres and redis are healthy"
    exit 0
  fi
  echo "waiting for healthy postgres/redis (${i}/${TRIES})"
  sleep 2
done

echo "timed out waiting for postgres/redis" >&2
docker compose -f "${COMPOSE_FILE}" -f "${DEV_FILE}" --profile dev ps
exit 1
