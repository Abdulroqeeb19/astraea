/**
 * Paid unlocks, stored on D1 and keyed to the signed-in Freebuff user.
 *
 * There are no subscriptions. A feature is bought once and stays on the
 * account. The owner allowlist is a comma-separated list of Freebuff `sub`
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
  'CREATE TABLE IF NOT EXISTS paystack_orders (reference TEXT PRIMARY KEY, user_sub TEXT NOT NULL, feature TEXT NOT NULL, chart_key TEXT, amount INTEGER NOT NULL, currency TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL)',
];

const schemas = new WeakMap();

/** True when this signed-in user is the deployment's owner. */
const listOf = (value) => String(value || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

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

    /** Record a payment once; re-running the same reference is harmless. */
    recordPayment: (row) => run(
      `INSERT INTO paystack_orders (reference, user_sub, feature, chart_key, amount, currency, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(reference) DO UPDATE SET status = excluded.status`,
      row.reference, row.sub, row.feature, row.chartKey || null, row.amount, row.currency, row.status,
      new Date().toISOString(),
    ),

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
