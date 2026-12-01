/**
 * A portable export of the rows that cannot be recomputed.
 *
 * Subscribers, their transfer claims, the paid unlocks and the Paystack orders
 * behind them are the only state this deployment cannot rebuild from code and
 * the sky. The export is JSON so it survives a schema change and can be read by
 * a human; scripts/restore-backup.mjs turns it back into SQL.
 *
 * What is deliberately left out: security_ips, rate_limits and assistant_usage.
 * They are disposable state (an IP block list, a counter for a day), and
 * restoring them would carry a stale block or a stale spend counter forward.
 */
export const BACKUP_TABLES = [
  {
    name: 'subscribers',
    columns: ['id', 'email', 'token', 'confirm_token', 'profile', 'created_at', 'confirmed_at', 'unsubscribed_at', 'last_sent'],
    order: 'created_at',
  },
  {
    name: 'bank_transfers',
    columns: ['id', 'user_sub', 'feature', 'chart_key', 'amount', 'currency', 'payer_name', 'transfer_ref', 'note', 'status', 'created_at', 'decided_at'],
    order: 'created_at',
  },
  {
    name: 'chart_unlocks',
    columns: ['user_sub', 'feature', 'chart_key', 'reference', 'amount', 'currency', 'created_at'],
    order: 'created_at',
  },
  {
    name: 'paystack_orders',
    columns: ['reference', 'user_sub', 'feature', 'chart_key', 'amount', 'currency', 'status', 'created_at'],
    order: 'created_at',
  },
];

/** Constant-time comparison, so a wrong token cannot be found by timing. */
export function validBackupToken(expected, given) {
  const a = String(expected || '');
  const b = String(given || '');
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The token from an `Authorization: Bearer …` header. */
export function bearerToken(request) {
  const header = String(request.headers.get('authorization') || '');
  return header.replace(/^Bearer\s+/i, '').trim();
}

/** Every row of every backed-up table, with the count of each. */
export async function backupDump(env) {
  if (!env.DB) throw new Error('no D1 binding named DB');
  const tables = {};
  const counts = {};
  for (const table of BACKUP_TABLES) {
    const { results } = await env.DB
      .prepare(`SELECT ${table.columns.join(', ')} FROM ${table.name} ORDER BY ${table.order}`)
      .all();
    tables[table.name] = results || [];
    counts[table.name] = tables[table.name].length;
  }
  return { schemaVersion: 1, generatedAt: new Date().toISOString(), counts, tables };
}
