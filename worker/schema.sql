-- Reference copy of the schema the Worker creates on first use.
-- It exists so the shape is readable and can be applied by hand if needed:
--   npx wrangler d1 execute cosmoryth-subscribers --local --file worker/schema.sql
CREATE TABLE IF NOT EXISTS subscribers (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  token TEXT NOT NULL UNIQUE,
  confirm_token TEXT,
  confirm_expires_at TEXT,
  profile TEXT NOT NULL,
  created_at TEXT NOT NULL,
  confirmed_at TEXT,
  unsubscribed_at TEXT,
  last_sent TEXT,
  last_sent_at TEXT,
  last_failed_at TEXT,
  last_error TEXT,
  account_sub TEXT
);
CREATE INDEX IF NOT EXISTS subscribers_confirm ON subscribers (confirm_token);

-- Which migrations have run. Created by worker/migrate.js on first use; a
-- restore or a hand-applied schema needs it too, or the runner replays old work.
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL
);
INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES
  (1, 'initial', '2026-01-01T00:00:00.000Z'),
  (2, 'schema_version_tracking', '2026-01-01T00:00:00.000Z'),
  (3, 'digest_sent_at', '2026-01-01T00:00:00.000Z'),
  (4, 'digest_failure_state', '2026-01-01T00:00:00.000Z'),
  (5, 'confirm_expiry', '2026-01-01T00:00:00.000Z'),
  (6, 'owner_actions', '2026-01-01T00:00:00.000Z'),
  (7, 'local_accounts', '2026-01-01T00:00:00.000Z'),
  (8, 'account_digest_link', '2026-01-01T00:00:00.000Z'),
  (9, 'threat_evidence', '2026-01-01T00:00:00.000Z'),
  (10, 'payment_ledger_and_webhook_events', '2026-01-01T00:00:00.000Z');

-- Accounts owned by this deployment, written only after a mailed code proves
-- the address. A password hash is null for an account that only ever signs in
-- with an emailed code.
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT,
  created_at TEXT NOT NULL,
  email_verified_at TEXT,
  last_signin_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS accounts_email ON accounts (email);

-- Session ids are stored hashed, so a database read cannot be replayed as a
-- cookie. Signing out deletes the row.
CREATE TABLE IF NOT EXISTS auth_sessions (
  id_hash TEXT PRIMARY KEY,
  user_sub TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_sessions_user ON auth_sessions (user_sub);

-- Six-digit sign-in codes, stored as an HMAC and deleted once used.
CREATE TABLE IF NOT EXISTS auth_codes (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

-- One row per paid unlock, keyed to the signed-in account (sub).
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

-- Per-IP reputation. Enough strikes in the window blocks the address for a
-- day; the owner can see and release addresses at /api/security/ips.
CREATE TABLE IF NOT EXISTS security_ips (
  ip TEXT PRIMARY KEY,
  strikes INTEGER NOT NULL,
  window_start INTEGER NOT NULL,
  blocked_until INTEGER NOT NULL,
  reason TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS security_ips_blocked ON security_ips (blocked_until);

-- Durable fixed-window counters for the routes that cost money or invite
-- guessing.
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

-- Who changed what, when. Written by the owner routes and never updated or
-- deleted; left out of the backup dump on purpose.
CREATE TABLE IF NOT EXISTS owner_actions (
  id TEXT PRIMARY KEY,
  actor_sub TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  created_at TEXT NOT NULL,
  ip TEXT
);
CREATE INDEX IF NOT EXISTS owner_actions_created ON owner_actions (created_at);

-- Every Paystack reference seen, so a replayed webhook cannot double-grant.
CREATE TABLE IF NOT EXISTS paystack_orders (
  reference TEXT PRIMARY KEY,
  user_sub TEXT NOT NULL,
  feature TEXT NOT NULL,
  chart_key TEXT,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL,
  event_hash TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS webhook_events (
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT,
  body_hash TEXT,
  received_at TEXT NOT NULL,
  PRIMARY KEY (provider, event_id)
);
CREATE INDEX IF NOT EXISTS webhook_events_received ON webhook_events (received_at);

CREATE TABLE IF NOT EXISTS payment_ledger (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  reference TEXT NOT NULL,
  order_reference TEXT,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL,
  event_hash TEXT,
  user_sub TEXT,
  feature TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS payment_ledger_ref ON payment_ledger (reference, created_at);

-- One evidence row per request. Append-only from every route: the Worker only
-- deletes rows older than 90 days, so the record cannot be rewritten from the
-- app. The owner exports a per-address summary at /api/security/ips?format=abuse.
CREATE TABLE IF NOT EXISTS security_events (
  id TEXT PRIMARY KEY,
  ip TEXT NOT NULL,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  status INTEGER NOT NULL,
  kind TEXT,
  score INTEGER NOT NULL,
  ua TEXT,
  user_sub TEXT,
  country TEXT,
  asn TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS security_events_created ON security_events (created_at);
CREATE INDEX IF NOT EXISTS security_events_ip ON security_events (ip, created_at);

-- The blocklist with the 1 hour, 24 hours, 7 days, permanent ladder. `key` is
-- a single address or a CIDR range.
CREATE TABLE IF NOT EXISTS security_blocks (
  key TEXT PRIMARY KEY,
  reason TEXT NOT NULL,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  hits INTEGER NOT NULL,
  strikes INTEGER NOT NULL,
  window_start INTEGER NOT NULL,
  level INTEGER NOT NULL,
  ban_until INTEGER NOT NULL,
  permanent INTEGER NOT NULL,
  asn TEXT,
  country TEXT
);
CREATE INDEX IF NOT EXISTS security_blocks_until ON security_blocks (ban_until);

-- Addresses and ranges that always pass: owner networks, payment webhooks'
-- egress, uptime monitors.
CREATE TABLE IF NOT EXISTS security_allowlist (
  cidr TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Maintained feed ranges: 'tor', 'datacenter', 'proxy', or 'ban' for a range
-- the owner decided to block outright.
CREATE TABLE IF NOT EXISTS security_nets (
  cidr TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  label TEXT,
  updated_at TEXT NOT NULL
);

-- Country rules and other switches. Both country lists are empty by default.
CREATE TABLE IF NOT EXISTS security_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Remedy plan data synced from signed-in accounts, keyed by chart.
CREATE TABLE IF NOT EXISTS remedy_plans (
  user_sub TEXT NOT NULL,
  chart_key TEXT NOT NULL,
  plan_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_sub, chart_key)
);
