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

-- One row per paid unlock, keyed to the signed-in Freebuff user (sub).
CREATE TABLE IF NOT EXISTS chart_unlocks (
  user_sub TEXT NOT NULL,
  feature TEXT NOT NULL,
  chart_key TEXT NOT NULL,
  reference TEXT,
  amount INTEGER,
  currency TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_sub, feature, chart_key)
);

-- A buyer's claim that they sent a direct bank transfer, awaiting the owner.
-- Approval writes a chart_unlocks row; the reference is unique so one receipt
-- cannot be claimed twice.
CREATE TABLE IF NOT EXISTS bank_transfers (
  id TEXT PRIMARY KEY,
  user_sub TEXT NOT NULL,
  feature TEXT NOT NULL,
  chart_key TEXT NOT NULL,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  payer_name TEXT NOT NULL,
  transfer_ref TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  decided_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS bank_transfers_ref ON bank_transfers (transfer_ref);

-- One row per UTC day for the assistant's shared spend cap, so a crowd of new
-- clients still cannot spend past the day's allowance.
CREATE TABLE IF NOT EXISTS assistant_usage (
  day TEXT PRIMARY KEY,
  used INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);

-- Every Paystack reference seen, so a replayed webhook cannot double-grant.
CREATE TABLE IF NOT EXISTS paystack_orders (
  reference TEXT PRIMARY KEY,
  user_sub TEXT NOT NULL,
  feature TEXT NOT NULL,
  chart_key TEXT,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);
