/**
 * Schema versioning for D1.
 *
 * Each migration has a version, a forward (up) statement list and a reverse
 * (down) list. The runner records applied versions in `schema_migrations` and
 * only runs the ones that are missing, so a deploy never re-runs old work and
 * a rollback can step backwards one version at a time.
 *
 * Migrations must be backward compatible: additive columns/tables only, and a
 * column is never dropped in the same release that stops reading it.
 */
const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)',
];

export const MIGRATIONS = [
  {
    version: 1,
    name: 'initial',
    up: [
      'CREATE TABLE IF NOT EXISTS subscribers (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, token TEXT NOT NULL UNIQUE, confirm_token TEXT, profile TEXT NOT NULL, created_at TEXT NOT NULL, confirmed_at TEXT, unsubscribed_at TEXT, last_sent TEXT)',
      'CREATE INDEX IF NOT EXISTS subscribers_confirm ON subscribers (confirm_token)',
      'CREATE TABLE IF NOT EXISTS chart_unlocks (user_sub TEXT NOT NULL, feature TEXT NOT NULL, chart_key TEXT NOT NULL, reference TEXT, amount INTEGER, currency TEXT, created_at TEXT NOT NULL, PRIMARY KEY (user_sub, feature, chart_key))',
      'CREATE TABLE IF NOT EXISTS paystack_orders (reference TEXT PRIMARY KEY, user_sub TEXT NOT NULL, feature TEXT NOT NULL, chart_key TEXT, amount INTEGER NOT NULL, currency TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS bank_transfers (id TEXT PRIMARY KEY, user_sub TEXT NOT NULL, feature TEXT NOT NULL, chart_key TEXT NOT NULL, amount INTEGER NOT NULL, currency TEXT NOT NULL, payer_name TEXT NOT NULL, transfer_ref TEXT NOT NULL, note TEXT, status TEXT NOT NULL, created_at TEXT NOT NULL, decided_at TEXT)',
      'CREATE UNIQUE INDEX IF NOT EXISTS bank_transfers_ref ON bank_transfers (transfer_ref)',
      'CREATE TABLE IF NOT EXISTS assistant_usage (day TEXT PRIMARY KEY, used INTEGER NOT NULL, updated_at TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS security_ips (ip TEXT PRIMARY KEY, strikes INTEGER NOT NULL, window_start INTEGER NOT NULL, blocked_until INTEGER NOT NULL, reason TEXT, updated_at TEXT NOT NULL)',
      'CREATE INDEX IF NOT EXISTS security_ips_blocked ON security_ips (blocked_until)',
      'CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, window_start INTEGER NOT NULL)',
    ],
    down: [],
  },
  {
    version: 2,
    name: 'schema_version_tracking',
    up: SCHEMA,
    down: ['DROP TABLE IF EXISTS schema_migrations'],
  },
  {
    version: 4,
    name: 'digest_failure_state',
    /* Why a send failed, so a run that keeps failing is visible instead of
       looking the same as a subscriber who is simply not due yet. */
    up: [
      'ALTER TABLE subscribers ADD COLUMN last_failed_at TEXT',
      'ALTER TABLE subscribers ADD COLUMN last_error TEXT',
    ],
    down: [],
  },
  {
    version: 3,
    name: 'digest_sent_at',
    /* Backward compatible: the previous release never writes this column, so
       an old Worker and a new one can share the database during a rollout. */
    up: ['ALTER TABLE subscribers ADD COLUMN last_sent_at TEXT'],
    down: [],
  },
  {
    version: 5,
    name: 'confirm_expiry',
    /* A confirmation link now dies after 48 hours. Existing rows have no
       deadline and are treated as expired, so an old mail proves nothing. */
    up: ['ALTER TABLE subscribers ADD COLUMN confirm_expires_at TEXT'],
    down: [],
  },
  {
    version: 7,
    name: 'local_accounts',
    /* Accounts belong to this deployment now: an email and a PBKDF2 password,
       or a short-lived code mailed to that address. Sessions are rows so a
       sign-out is immediate, and codes are stored as HMACs only. */
    up: [
      'CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password_hash TEXT, created_at TEXT NOT NULL, email_verified_at TEXT, last_signin_at TEXT)',
      'CREATE UNIQUE INDEX IF NOT EXISTS accounts_email ON accounts (email)',
      'CREATE TABLE IF NOT EXISTS auth_sessions (id_hash TEXT PRIMARY KEY, user_sub TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL)',
      'CREATE INDEX IF NOT EXISTS auth_sessions_user ON auth_sessions (user_sub)',
      'CREATE TABLE IF NOT EXISTS auth_codes (email TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL, created_at INTEGER NOT NULL)',
    ],
    down: [
      'DROP TABLE IF EXISTS auth_codes',
      'DROP TABLE IF EXISTS auth_sessions',
      'DROP TABLE IF EXISTS accounts',
    ],
  },
  {
    version: 6,
    name: 'owner_actions',
    /* Who changed what, when. Owner actions used to leave no trace at all, so a
       refund or a purge could only be inferred from its effects. Append-only:
       nothing in the Worker updates or deletes these rows, and they are left out
       of the backup dump on purpose. */
    up: [
      'CREATE TABLE IF NOT EXISTS owner_actions (id TEXT PRIMARY KEY, actor_sub TEXT NOT NULL, action TEXT NOT NULL, target TEXT, created_at TEXT NOT NULL, ip TEXT)',
      'CREATE INDEX IF NOT EXISTS owner_actions_created ON owner_actions (created_at)',
    ],
    down: ['DROP TABLE IF EXISTS owner_actions'],
  },
  {
    version: 8,
    name: 'account_digest_link',
    /* A digest subscription can belong to an account: one address, one record,
       and one place to turn it off. Anonymous subscribers keep a null link. */
    up: ['ALTER TABLE subscribers ADD COLUMN account_sub TEXT'],
    down: [],
  },
  {
    version: 11,
    name: 'remedy_plans',
    up: [
      'CREATE TABLE IF NOT EXISTS remedy_plans (user_sub TEXT NOT NULL, chart_key TEXT NOT NULL, plan_json TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (user_sub, chart_key))',
    ],
    down: ['DROP TABLE IF EXISTS remedy_plans'],
  },
  {
    version: 10,
    name: 'payment_ledger_and_webhook_events',
    /* Payment security: an append-only-ish ledger row per order carries the
       raw event hash, and processed webhook events are recorded so a replay
       cannot double-grant. Additive only. */
    up: [
      "ALTER TABLE paystack_orders ADD COLUMN event_hash TEXT",
      'CREATE TABLE IF NOT EXISTS webhook_events (provider TEXT NOT NULL, event_id TEXT NOT NULL, event_type TEXT, body_hash TEXT, received_at TEXT NOT NULL, PRIMARY KEY (provider, event_id))',
      'CREATE INDEX IF NOT EXISTS webhook_events_received ON webhook_events (received_at)',
      'CREATE TABLE IF NOT EXISTS payment_ledger (id TEXT PRIMARY KEY, provider TEXT NOT NULL, reference TEXT NOT NULL, order_reference TEXT, amount INTEGER NOT NULL, currency TEXT NOT NULL, status TEXT NOT NULL, event_hash TEXT, user_sub TEXT, feature TEXT, created_at TEXT NOT NULL)',
      'CREATE INDEX IF NOT EXISTS payment_ledger_ref ON payment_ledger (reference, created_at)',
    ],
    down: [],
  },
  {
    version: 9,
    name: 'threat_evidence',
    /* One evidence row per request, a blocklist with an escalating ladder,
       an allowlist and the feed tables for Tor and datacenter ranges. The
       events table is append-only in every route; the Worker deletes only by
       age (90 days), so the record cannot be rewritten from the app. */
    up: [
      'CREATE TABLE IF NOT EXISTS security_events (id TEXT PRIMARY KEY, ip TEXT NOT NULL, method TEXT NOT NULL, path TEXT NOT NULL, status INTEGER NOT NULL, kind TEXT, score INTEGER NOT NULL, ua TEXT, user_sub TEXT, country TEXT, asn TEXT, created_at TEXT NOT NULL)',
      'CREATE INDEX IF NOT EXISTS security_events_created ON security_events (created_at)',
      'CREATE INDEX IF NOT EXISTS security_events_ip ON security_events (ip, created_at)',
      'CREATE TABLE IF NOT EXISTS security_blocks (key TEXT PRIMARY KEY, reason TEXT NOT NULL, first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL, hits INTEGER NOT NULL, strikes INTEGER NOT NULL, window_start INTEGER NOT NULL, level INTEGER NOT NULL, ban_until INTEGER NOT NULL, permanent INTEGER NOT NULL, asn TEXT, country TEXT)',
      'CREATE INDEX IF NOT EXISTS security_blocks_until ON security_blocks (ban_until)',
      'CREATE TABLE IF NOT EXISTS security_allowlist (cidr TEXT PRIMARY KEY, label TEXT NOT NULL, created_at TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS security_nets (cidr TEXT PRIMARY KEY, kind TEXT NOT NULL, label TEXT, updated_at TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS security_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)',
    ],
    down: [
      'DROP TABLE IF EXISTS security_settings',
      'DROP TABLE IF EXISTS security_nets',
      'DROP TABLE IF EXISTS security_allowlist',
      'DROP TABLE IF EXISTS security_blocks',
      'DROP TABLE IF EXISTS security_events',
    ],
  },
];

const applied = new WeakMap();

export async function migrate(db) {
  if (!db) return;
  if (applied.has(db)) return applied.get(db);
  const promise = (async () => {
    for (const s of SCHEMA) await db.prepare(s).run();
    const { results } = await db.prepare('SELECT version FROM schema_migrations').all();
    const have = new Set((results || []).map((r) => Number(r.version)));
    for (const m of MIGRATIONS) {
      if (have.has(m.version)) continue;
      for (const stmt of m.up) await db.prepare(stmt).run();
      await db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
        .bind(m.version, m.name, new Date().toISOString()).run();
    }
  })();
  applied.set(db, promise);
  try {
    await promise;
  } catch (err) {
    applied.delete(db);
    throw err;
  }
  return promise;
}

export async function rollback(db, toVersion) {
  if (!db) return;
  const { results } = await db.prepare('SELECT version FROM schema_migrations ORDER BY version DESC').all();
  for (const row of results || []) {
    const v = Number(row.version);
    if (v <= toVersion) break;
    const m = MIGRATIONS.find((x) => x.version === v);
    if (!m) continue;
    for (const stmt of m.down || []) await db.prepare(stmt).run();
    await db.prepare('DELETE FROM schema_migrations WHERE version = ?').bind(v).run();
  }
}