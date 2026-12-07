#!/usr/bin/env bash
# TEMPLATE — daily Postgres backup for the Hostinger VPS.
# Do not expose the backup directory via Nginx or any public share.
# Do not run this until Phase 1 has a database worth backing up.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
COMPOSE_FILE="${ROOT_DIR}/infra/docker-compose.yml"
BACKUP_DIR="${MRD_BACKUP_DIR:-${ROOT_DIR}/infra/.data/backups}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="${BACKUP_DIR}/mrd-${STAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}" || true

docker compose -f "${COMPOSE_FILE}" --profile production exec -T postgres \
  pg_dump -U "${POSTGRES_USER:-mrd}" -d "${POSTGRES_DB:-mrd}" --no-owner --no-acl \
  | gzip -9 > "${FILE}"

echo "Wrote ${FILE}"
