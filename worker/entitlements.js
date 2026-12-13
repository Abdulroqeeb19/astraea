/**
 * Paid unlocks, stored on D1 and keyed to the signed-in account.
 *
 * There are no subscriptions. A feature is bought once and stays on the
 * account. The owner allowlist is a comma-separated list of account `sub`
 * values in OWNER_SUBS; an owner is entitled to everything without a payment.
 * Ownership is decided by the account id alone: an account id cannot be
 * re-registered or reassigned, whereas an email can be changed, so an address
 * is never an identity here.
 *
 * Rows are always written from the server's own view of who paid, never from a
 * client-supplied user id.
 */

import { migrate } from './migrate.js';

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS chart_unlocks (user_sub TEXT NOT NULL, feature TEXT NOT NULL, chart_key TEXT NOT NULL, reference TEXT, amount INTEGER, currency TEXT, created_at TEXT NOT NULL, PRIMARY KEY (user_sub, feature, chart_key))',
  'CREATE TABLE IF NOT EXISTS paystack_orders (reference TEXT PRIMARY KEY, user_sub TEXT NOT NULL, feature TEXT NOT NULL, chart_key TEXT, amount INTEGER NOT NULL, currency TEXT NOT NULL, status TEXT NOT NULL, event_hash TEXT, created_at TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS webhook_events (provider TEXT NOT NULL, event_id TEXT NOT NULL, event_type TEXT, body_hash TEXT, received_at TEXT NOT NULL, PRIMARY KEY (provider, event_id))',
  'CREATE TABLE IF NOT EXISTS payment_ledger (id TEXT PRIMARY KEY, provider TEXT NOT NULL, reference TEXT NOT NULL, order_reference TEXT, amount INTEGER NOT NULL, currency TEXT NOT NULL, status TEXT NOT NULL, event_hash TEXT, user_sub TEXT, feature TEXT, created_at TEXT NOT NULL)',
];

const schemas = new WeakMap();

/** True when this signed-in user is the deployment's owner. */
const listOf = (value) => String(value || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

/* Review mode, 13 December 2026. Every paid view is open to every visitor
   while the site is reviewed. Set REVIEW_FREE_ACCESS=off in the deployment to
   restore the paywall without a code change. Remove this block when the review
   is over. */
const REVIEW_OPEN = true;
export function freeAccess(env) {
  const v = String(env?.REVIEW_FREE_ACCESS ?? '').trim().toLowerCase();
  if (['off', '0', 'false', 'no'].includes(v)) return false;
  if (['on', '1', 'true', 'yes'].includes(v)) return true;
  return REVIEW_OPEN;
}

export function isOwner(env, user) {
  if (!user || !user.sub) return false;
  return listOf(env.OWNER_SUBS).includes(user.sub);
}

/** A D1-backed entitlement store. */
export async function openEntitlements(db) {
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
  const all = (sql, ...args) => db.prepare(sql).bind(...args).all();
  const run = (sql, ...args) => db.prepare(sql).bind(...args).run();

  return {
    /** The feature/chart pairs this user has unlocked. */
    listFor: async (sub) => {
      const { results } = await all('SELECT feature, chart_key FROM chart_unlocks WHERE user_sub = ?', sub);
      return (results || []).map((r) => ({ feature: r.feature, chartKey: r.chart_key }));
    },

    has: async (sub, feature, chartKey) => {
      const row = await first(
        'SELECT 1 AS hit FROM chart_unlocks WHERE user_sub = ? AND feature = ? AND chart_key = ?',
        sub, feature, chartKey,
      );
      return !!row;
    },

    /** Record a payment once; re-running the same reference is harmless. An
        event hash is kept so the ledger can point at the raw event. */
    recordPayment: (row) => run(
      `INSERT INTO paystack_orders (reference, user_sub, feature, chart_key, amount, currency, status, event_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(reference) DO UPDATE SET status = excluded.status,
         event_hash = COALESCE(excluded.event_hash, paystack_orders.event_hash),
         amount = excluded.amount, currency = excluded.currency`,
      row.reference, row.sub, row.feature, row.chartKey || null, row.amount, row.currency, row.status,
      row.eventHash || null, new Date().toISOString(),
    ),

    /** Append a row to the payment ledger. Append-only: callers never update. */
    appendLedger: (row) => run(
      `INSERT INTO payment_ledger (id, provider, reference, order_reference, amount, currency, status, event_hash, user_sub, feature, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      crypto.randomUUID(), row.provider, row.reference, row.orderReference || null, row.amount, row.currency,
      row.status, row.eventHash || null, row.sub || null, row.feature || null, new Date().toISOString(),
    ),

    hasWebhookEvent: async (provider, eventId) => {
      const row = await first('SELECT 1 AS hit FROM webhook_events WHERE provider = ? AND event_id = ?', provider, eventId);
      return !!row;
    },
    recordWebhookEvent: (provider, eventId, eventType, bodyHash) => run(
      'INSERT OR IGNORE INTO webhook_events (provider, event_id, event_type, body_hash, received_at) VALUES (?, ?, ?, ?, ?)',
      provider, eventId, eventType || null, bodyHash || null, new Date().toISOString(),
    ),

    markFailed: (reference) => run("UPDATE paystack_orders SET status = 'failed' WHERE reference = ?", reference),
    markDisputed: (reference) => run("UPDATE paystack_orders SET status = 'disputed' WHERE reference = ?", reference),
    markAbandoned: (reference) => run("UPDATE paystack_orders SET status = 'abandoned' WHERE reference = ?", reference),

    paymentByReference: (reference) => first('SELECT * FROM paystack_orders WHERE reference = ?', reference),

    /** Mark the order behind a reversed payment, so the record stays truthful. */
    markRefunded: (reference) => run(
      "UPDATE paystack_orders SET status = 'refunded' WHERE reference = ?", reference,
    ),

    /** Take back the feature a fully refunded payment granted. */
    revoke: (reference) => run('DELETE FROM chart_unlocks WHERE reference = ?', reference),

    /** Recent orders, newest first, for the owner's payments view. */
    recentOrders: async (limit = 25) => {
      const n = Math.max(1, Math.min(100, Number(limit) || 25));
      const { results } = await all(
        'SELECT reference, user_sub, feature, chart_key, amount, currency, status, created_at FROM paystack_orders ORDER BY created_at DESC LIMIT ?',
        n,
      );
      return results || [];
    },

    /** How many unlocks each reference still holds, so a refund is visible. */
    unlockCounts: async () => {
      const { results } = await all('SELECT reference, COUNT(*) AS n FROM chart_unlocks GROUP BY reference');
      return Object.fromEntries((results || []).map((r) => [r.reference, Number(r.n) || 0]));
    },

    grant: (sub, feature, chartKey, { reference, amount, currency }) => run(
      `INSERT INTO chart_unlocks (user_sub, feature, chart_key, reference, amount, currency, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_sub, feature, chart_key) DO NOTHING`,
      sub, feature, chartKey, reference || null, Number(amount) || 0, currency || 'NGN',
      new Date().toISOString(),
    ),

    /* Remove every unlock for a user (data deletion). Orders are kept for audit. */
    revokeAll: (sub) => run('DELETE FROM chart_unlocks WHERE user_sub = ?', sub),

    /** Paid orders whose unlock is missing: a webhook that never arrived. */
    paidWithoutUnlock: async (limit = 100) => {
      const n = Math.max(1, Math.min(500, Number(limit) || 100));
      const { results } = await all(
        `SELECT o.reference, o.user_sub, o.feature, o.chart_key, o.amount, o.currency, o.created_at
         FROM paystack_orders o
         LEFT JOIN chart_unlocks u ON u.reference = o.reference
         WHERE o.status = 'success' AND o.chart_key IS NOT NULL AND u.reference IS NULL
         ORDER BY o.created_at LIMIT ?`,
        n,
      );
      return results || [];
    },

    /** Fully refunded orders that still hold an unlock: a refund we never saw. */
    refundedStillUnlocked: async (limit = 100) => {
      const n = Math.max(1, Math.min(500, Number(limit) || 100));
      const { results } = await all(
        `SELECT o.reference, o.user_sub, o.feature, o.chart_key
         FROM paystack_orders o
         JOIN chart_unlocks u ON u.reference = o.reference
         WHERE o.status = 'refunded'
         LIMIT ?`,
        n,
      );
      return results || [];
    },
  };
}
