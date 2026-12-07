-- News ingest expands one article into one row per tagged ticker.
-- UNIQUE (url, content_sha256) kept only the first symbol and dropped the rest.

ALTER TABLE news_events DROP CONSTRAINT IF EXISTS news_events_url_content_sha256_key;
ALTER TABLE news_events DROP CONSTRAINT IF EXISTS news_events_url_content_sha256_unique;

ALTER TABLE news_events ADD CONSTRAINT news_events_url_hash_ticker_uidx
  UNIQUE (url, content_sha256, ticker);
