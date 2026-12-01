/**
 * Paid unlocks, stored on D1 and keyed to the signed-in Freebuff user.
 *
 * There are no subscriptions. A feature is bought once and stays on the
 * account. The owner allowlist is a comma-separated list of Freebuff `sub`
 * values in OWNER_SUBS; an owner is entitled to everything without a payment.
 *
 * OWNER_EMAILS names the same owner by account email instead, for a deployment
 * whose `sub` is not known yet. It only counts while the visitor is signed in
 * and the sign-in has not marked the address unverified, and the `sub` list
 * stays the stronger form because an account id cannot be re-registered.
 *
 * Rows are always written from the server's own view of who paid, never from a
 * client-supplied user id.
 */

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
  if (listOf(env.OWNER_SUBS).includes(user.sub)) return true;

  /* An email is only an identity because the sign-in just proved it, and an
     unverified claim is refused rather than trusted. */
  const email = String(user.email || '').trim().toLowerCase();
  if (!email || user.email_verified === false) return false;
  return listOf(env.OWNER_EMAILS).some((e) => e.toLowerCase() === email);
}

/** A D1-backed entitlement store. */
export async function openEntitlements(db) {
  if (!db) throw new Error('no D1 binding named DB');
  if (!schemas.has(db)) {
    schemas.set(db, (async () => {
      for (const statement of SCHEMA) await db.prepare(statement).run();
    })());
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

    grant: (sub, feature, chartKey, { reference, amount, currency }) => run(
      `INSERT INTO chart_unlocks (user_sub, feature, chart_key, reference, amount, currency, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_sub, feature, chart_key) DO NOTHING`,
      sub, feature, chartKey, reference || null, Number(amount) || 0, currency || 'NGN',
      new Date().toISOString(),
    ),
  };
}
