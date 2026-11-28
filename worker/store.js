/**
 * Subscriber storage on D1.
 *
 * The table is created on first use so a fresh deployment works without a
 * migration step; `CREATE TABLE IF NOT EXISTS` is safe to repeat, and the
 * promise is cached per binding so an isolate runs it once.
 */
/* One statement per line: D1's exec treats each line as its own statement. */
const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS subscribers (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, token TEXT NOT NULL UNIQUE, confirm_token TEXT, profile TEXT NOT NULL, created_at TEXT NOT NULL, confirmed_at TEXT, unsubscribed_at TEXT, last_sent TEXT)',
  'CREATE INDEX IF NOT EXISTS subscribers_confirm ON subscribers (confirm_token)',
];

const schemas = new WeakMap();

const toSub = (row) => (row ? {
  id: row.id,
  email: row.email,
  token: row.token,
  confirmToken: row.confirm_token,
  profile: safeJson(row.profile),
  createdAt: row.created_at,
  confirmedAt: row.confirmed_at,
  unsubscribedAt: row.unsubscribed_at,
  lastSent: row.last_sent,
} : null);

function safeJson(text) {
  try { return JSON.parse(text); } catch { return null; }
}

/** A subscriber store bound to one D1 database. */
export async function openStore(db) {
  if (!db) throw new Error('no D1 binding named DB');
  if (!schemas.has(db)) {
    schemas.set(db, (async () => {
      for (const statement of SCHEMA) await db.prepare(statement).run();
    })());
  }
  await schemas.get(db);

  const first = (sql, ...args) => db.prepare(sql).bind(...args).first();
  const run = (sql, ...args) => db.prepare(sql).bind(...args).run();

  return {
    byEmail: async (email) => toSub(await first('SELECT * FROM subscribers WHERE email = ?', email)),
    byToken: async (token) => toSub(await first('SELECT * FROM subscribers WHERE token = ?', token)),
    byConfirmToken: async (token) => toSub(await first('SELECT * FROM subscribers WHERE confirm_token = ?', token)),

    /* One row per address: signing up again after leaving clears the leave. */
    save: (row) => run(
      `INSERT INTO subscribers (id, email, token, confirm_token, profile, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(email) DO UPDATE SET
         token = excluded.token,
         confirm_token = excluded.confirm_token,
         profile = excluded.profile,
         unsubscribed_at = NULL,
         last_sent = NULL`,
      row.id, row.email, row.token, row.confirmToken, JSON.stringify(row.profile),
      new Date().toISOString(),
    ),

    setConfirmed: (id) => run(
      'UPDATE subscribers SET confirmed_at = ?, unsubscribed_at = NULL WHERE id = ?',
      new Date().toISOString(), id,
    ),

    setUnsubscribed: (id) => run(
      'UPDATE subscribers SET unsubscribed_at = ? WHERE id = ?',
      new Date().toISOString(), id,
    ),

    markSent: (id, iso) => run('UPDATE subscribers SET last_sent = ? WHERE id = ?', iso, id),

    listConfirmed: async () => {
      const { results } = await db
        .prepare('SELECT * FROM subscribers WHERE confirmed_at IS NOT NULL AND unsubscribed_at IS NULL')
        .all();
      return (results || []).map(toSub);
    },
  };
}
