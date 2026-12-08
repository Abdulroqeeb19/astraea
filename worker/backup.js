/**
 * A portable export of the rows that cannot be recomputed.
 *
 * Accounts, subscribers, their transfer claims, the paid unlocks and the
 * Paystack orders behind them are the only state this deployment cannot rebuild
 * from code and the sky. Each table is copied as it stands, so a column added later is
 * exported without touching this file, and scripts/restore-backup.mjs turns the
 * JSON back into SQL.
 *
 * Left out on purpose: security_ips, rate_limits and assistant_usage. Restoring
 * a stale IP block or a stale day's spend counter forward helps nobody.
 */
export const BACKUP_TABLES = ['accounts', 'subscribers', 'bank_transfers', 'chart_unlocks', 'paystack_orders'];

/** Constant-time comparison, so a wrong token cannot be found by timing. */
export function validBackupToken(expected, given) {
  const a = String(expected || '');
  const b = String(given || '');
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Every row of every backed-up table. */
export async function backupDump(env) {
  const tables = {};
  for (const name of BACKUP_TABLES) {
    const { results } = await env.DB.prepare(`SELECT * FROM ${name}`).all();
    tables[name] = results || [];
  }
  return { schemaVersion: 1, generatedAt: new Date().toISOString(), tables };
}
