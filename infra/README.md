# Infrastructure

- `docker-compose.yml` — Postgres, Redis, and production Nginx. Database ports are not published.
- `docker-compose.dev.yml` — loopback port mappings for local development.
- `postgres/init/` — extension bootstrap (`timescaledb`, `vector`).
- `nginx/` — TLS reverse-proxy placeholder for the Hostinger VPS.
- `scripts/backup-postgres.sh` — backup template; keep output off the public web root.
