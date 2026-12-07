-- Phase 0: enable extensions only. Relational schema lands in Phase 1.
-- TimescaleDB is typically preloaded by this image; CREATE EXTENSION is idempotent.
CREATE EXTENSION IF NOT EXISTS timescaledb;
CREATE EXTENSION IF NOT EXISTS vector;
