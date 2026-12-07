# API

Fastify REST API. Bound to `127.0.0.1` by default.

## Health

- `GET /health/live`
- `GET /health/ready`
- `GET /health`

## Phase 2 reads

Empty lists are successful outcomes.

- `GET /v1/providers/status`
- `GET /v1/research-runs`
- `GET /v1/research-runs/latest`
- `GET /v1/sources`
- `GET /v1/candidates`
- `GET /v1/dev/fixtures/market` (requires `ENABLE_DEV_FIXTURES=true`)

```bash
pnpm dev:api
```
