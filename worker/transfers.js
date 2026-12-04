/**
 * Direct bank transfers, for buyers who would rather send money to the
 * deployment's own African bank account than pay through a card.
 *
 * The browser never decides that money arrived. It files a claim with the
 * transfer reference, and only the owner, signed in on the owner allowlist, can
 * approve it. Approval writes the same unlock row a Paystack payment writes.
 */

const MAX_PAYER = 80;
const MAX_NOTE = 400;

import { migrate } from './migrate.js';

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS bank_transfers (id TEXT PRIMARY KEY, user_sub TEXT NOT NULL, feature TEXT NOT NULL, chart_key TEXT NOT NULL, amount INTEGER NOT NULL, currency TEXT NOT NULL, payer_name TEXT NOT NULL, transfer_ref TEXT NOT NULL, note TEXT, status TEXT NOT NULL, created_at TEXT NOT NULL, decided_at TEXT)',
  'CREATE UNIQUE INDEX IF NOT EXISTS bank_transfers_ref ON bank_transfers (transfer_ref)',
];

const schemas = new WeakMap();

/** The account a buyer transfers to, or null when the deployment sets none. */
export function bankDetails(env) {
  const bank = String(env.BANK_NAME || '').trim();
  const name = String(env.BANK_ACCOUNT_NAME || '').trim();
  const number = String(env.BANK_ACCOUNT_NUMBER || '').replace(/[^0-9]/g, '');
  if (!bank || !name || number.length < 6) return null;
  return {
    bank,
    name,
    number,
    note: String(env.BANK_TRANSFER_NOTE || '').trim().slice(0, MAX_NOTE),
  };
}

/** The name the buyer's transfer came from, as they typed it. */
export function cleanPayerName(value) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (text.length < 2 || text.length > MAX_PAYER) return null;
  return text;
}

/** A bank reference is short, printable and has no spaces. */
export function cleanTransferRef(value) {
  const text = String(value ?? '').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{3,63}$/.test(text)) return null;
  return text;
}

export function cleanNote(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE);
}

/** A D1-backed store for transfer claims. */
export async function openTransfers(db) {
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
    create: (row) => run(
      `INSERT INTO bank_transfers
         (id, user_sub, feature, chart_key, amount, currency, payer_name, transfer_ref, note, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      row.id, row.sub, row.feature, row.chartKey, row.amount, row.currency,
      row.payerName, row.transferRef, row.note || null, row.createdAt,
    ),

    /** This user's claims that are still waiting on the owner. */
    pendingFor: async (sub) => {
      const { results } = await all(
        "SELECT feature, chart_key, created_at FROM bank_transfers WHERE user_sub = ? AND status = 'pending' ORDER BY created_at DESC",
        sub,
      );
      return (results || []).map((r) => ({
        feature: r.feature, chartKey: r.chart_key, createdAt: r.created_at,
      }));
    },

    /** Everything waiting on the owner, oldest first. */
    queue: async () => {
      const { results } = await all(
        "SELECT * FROM bank_transfers WHERE status = 'pending' ORDER BY created_at ASC",
      );
      return (results || []).map((r) => ({
        id: r.id,
        sub: r.user_sub,
        feature: r.feature,
        chartKey: r.chart_key,
        amount: r.amount,
        currency: r.currency,
        payerName: r.payer_name,
        transferRef: r.transfer_ref,
        note: r.note || '',
        createdAt: r.created_at,
      }));
    },

    /** How many claims are waiting, for the owner's menu badge. */
    countPending: async () => {
      const row = await first("SELECT COUNT(*) AS n FROM bank_transfers WHERE status = 'pending'");
      return Number(row?.n) || 0;
    },

    byId: (id) => first('SELECT * FROM bank_transfers WHERE id = ?', id),

    /** Move a pending claim once; a second click cannot flip it again. */
    decide: (id, status) => run(
      "UPDATE bank_transfers SET status = ?, decided_at = ? WHERE id = ? AND status = 'pending'",
      status, new Date().toISOString(), id,
    ),
  };
}
