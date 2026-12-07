-- Starred symbols for the research desk. Not a portfolio and not an order blotter.

CREATE TABLE IF NOT EXISTS watchlist (
  symbol TEXT PRIMARY KEY,
  created_at_utc TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);
