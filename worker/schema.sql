-- Reference copy of the schema the Worker creates on first use.
-- It exists so the shape is readable and can be applied by hand if needed:
--   npx wrangler d1 execute astraea-subscribers --local --file worker/schema.sql
CREATE TABLE IF NOT EXISTS subscribers (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  token TEXT NOT NULL UNIQUE,
  confirm_token TEXT,
  profile TEXT NOT NULL,
  created_at TEXT NOT NULL,
  confirmed_at TEXT,
  unsubscribed_at TEXT,
  last_sent TEXT
);
CREATE INDEX IF NOT EXISTS subscribers_confirm ON subscribers (confirm_token);
