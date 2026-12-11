/**
 * Subscriber storage on D1.
 *
 * The table is created on first use so a fresh deployment works without a
 * migration step; `CREATE TABLE IF NOT EXISTS` is safe to repeat, and the
 * promise is cached per binding so an isolate runs it once.
 */
/* One statement per line: D1's exec treats each line as its own statement. */
import { migrate } from './migrate.js';
import { normalizeEmail } from '../src/lib/subscriber.js';

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS subscribers (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, token TEXT NOT NULL UNIQUE, confirm_token TEXT, confirm_expires_at TEXT, profile TEXT NOT NULL, created_at TEXT NOT NULL, confirmed_at TEXT, unsubscribed_at TEXT, last_sent TEXT, last_sent_at TEXT, last_failed_at TEXT, last_error TEXT, account_sub TEXT)',
  'CREATE INDEX IF NOT EXISTS subscribers_confirm ON subscribers (confirm_token)',
];

const schemas = new WeakMap();

const toSub = (row) => (row ? {
  id: row.id,
  email: row.email,
  token: row.token,
  confirmToken: row.confirm_token,
  confirmExpiresAt: row.confirm_expires_at,
  profile: safeJson(row.profile),
  createdAt: row.created_at,
  confirmedAt: row.confirmed_at,
  unsubscribedAt: row.unsubscribed_at,
  lastSent: row.last_sent,
  accountSub: row.account_sub,
} : null);

function safeJson(text) {
  try { return JSON.parse(text); } catch { return null; }
}

/** A subscriber store bound to one D1 database. */
export async function openStore(db) {
  if (!db) throw new Error('no D1 binding named DB');
  if (!schemas.has(db)) {
    const promise = (async () => {
      await migrate(db);
      for (const statement of SCHEMA) await db.prepare(statement).run();
    })();
    schemas.set(db, promise);
    promise.catch(() => { schemas.delete(db); });
  }
  await schemas.get(db);

  const first = (sql, ...args) => db.prepare(sql).bind(...args).first();
  const run = (sql, ...args) => db.prepare(sql).bind(...args).run();

  return {
    byEmail: async (email) => {
      let address = '';
      try { address = normalizeEmail(email); } catch { address = ''; }
      if (!address) return null;
      return toSub(await first('SELECT * FROM subscribers WHERE email = ?', address));
    },
    byToken: async (token) => toSub(await first('SELECT * FROM subscribers WHERE token = ?', token)),
    byConfirmToken: async (token) => toSub(await first('SELECT * FROM subscribers WHERE confirm_token = ?', token)),
    byAccount: async (sub) => toSub(await first('SELECT * FROM subscribers WHERE account_sub = ?', sub)),

    /* One row per address: signing up again after leaving clears the leave. */
    save: (row) => {
      let email = row.email;
      try { email = normalizeEmail(row.email); } catch { email = String(row.email || ''); }
      return run(
        `INSERT INTO subscribers (id, email, token, confirm_token, confirm_expires_at, profile, created_at, account_sub)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(email) DO UPDATE SET
           token = excluded.token,
           confirm_token = excluded.confirm_token,
           confirm_expires_at = excluded.confirm_expires_at,
           profile = excluded.profile,
           account_sub = COALESCE(excluded.account_sub, subscribers.account_sub),
           unsubscribed_at = NULL,
           last_sent = NULL`,
        row.id, email, row.token, row.confirmToken, row.confirmExpiresAt,
        JSON.stringify(row.profile), new Date().toISOString(), row.accountSub || null,
      );
    },

    /* One confirm, and never a way back on the list: an unsubscribe stands until
       a fresh signup, so this leaves `unsubscribed_at` alone and drops the token
       that has done its job. */
    setConfirmed: (id) => run(
      `UPDATE subscribers SET confirmed_at = ?, confirm_token = NULL, confirm_expires_at = NULL
       WHERE id = ? AND unsubscribed_at IS NULL`,
      new Date().toISOString(), id,
    ),

    setUnsubscribed: (id) => run(
      'UPDATE subscribers SET unsubscribed_at = ? WHERE id = ?',
      new Date().toISOString(), id,
    ),

    markSent: (id, iso, at) => run(
      'UPDATE subscribers SET last_sent = ?, last_sent_at = ?, last_error = NULL WHERE id = ?',
      iso, at || new Date().toISOString(), id,
    ),

    /* A failed send is recorded, not swallowed: the next run retries the same
       subscriber, and the owner can see why it keeps failing. */
    markFailed: (id, message) => run(
      'UPDATE subscribers SET last_failed_at = ?, last_error = ? WHERE id = ?',
      new Date().toISOString(), String(message || 'send failed').slice(0, 200), id,
    ),

    /* Remove a subscriber and everything tied to them (GDPR-style deletion). */
    remove: (id) => run('DELETE FROM subscribers WHERE id = ?', id),

    listConfirmed: async () => {
      const { results } = await db
        .prepare('SELECT * FROM subscribers WHERE confirmed_at IS NOT NULL AND unsubscribed_at IS NULL')
        .all();
      return (results || []).map(toSub);
    },

    /* Unconfirmed signups that never clicked the link. Kept long enough for a
       slow reader to confirm, then removed: an unconfirmed list is a liability
       and a spam trap waiting to happen. */
    purgeStale: async ({ unconfirmedDays = 30 } = {}) => {
      const days = Math.max(1, Math.min(365, Number(unconfirmedDays) || 30));
      const cutoff = new Date(Date.now() - days * 86400000).toISOString();
      const result = await db
        .prepare('DELETE FROM subscribers WHERE confirmed_at IS NULL AND created_at < ?')
        .bind(cutoff)
        .run();
      return Number(result?.meta?.changes ?? result?.changes) || 0;
    },

    /* One page of subscribers who are due to hear from us, ordered by id so a
       cursor survives between invocations. The extra row only answers "is there
       another page?", so the page itself never exceeds `limit`. */
    listDue: async ({ afterId = '', limit = 25 } = {}) => {
      const size = Math.max(1, Math.min(200, Math.floor(Number(limit) || 25)));
      const { results } = await db
        .prepare(
          `SELECT * FROM subscribers
           WHERE confirmed_at IS NOT NULL AND unsubscribed_at IS NULL AND id > ?
           ORDER BY id LIMIT ?`,
        )
        .bind(String(afterId || ''), size + 1)
        .all();
      const all = (results || []).map(toSub);
      const more = all.length > size;
      const page = more ? all.slice(0, size) : all;
      return {
        subscribers: page,
        nextCursor: page.length ? page[page.length - 1].id : String(afterId || ''),
        done: !more,
      };
    },
  };
}
