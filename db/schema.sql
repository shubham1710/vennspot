-- Shared state for VennSpot: one row per group invite or poll.
-- Applied with: npx wrangler d1 execute vennspot --remote --file=db/schema.sql

CREATE TABLE IF NOT EXISTS docs (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS docs_expires_at ON docs (expires_at);
