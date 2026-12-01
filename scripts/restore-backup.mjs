#!/usr/bin/env node
/**
 * Turns a backup from GET /api/backup into SQL for `wrangler d1 execute`.
 *
 *   node scripts/restore-backup.mjs astraea-d1-2026-12-01.json > restore.sql
 *   npx wrangler d1 execute <database> --remote --file restore.sql
 *
 * The schema must exist first; apply worker/schema.sql before this file on a
 * fresh database. See BACKUP.md for the whole procedure.
 *
 * The script empties each table before writing it, because it restores a point
 * in time rather than merging two histories. Run it against a fresh database or
 * a copy first, and read the row counts it prints before applying it.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Mirrors worker/schema.sql; a dump that does not carry these keys is refused. */
export const RESTORE_TABLES = [
  { name: 'subscribers', columns: ['id', 'email', 'token', 'confirm_token', 'profile', 'created_at', 'confirmed_at', 'unsubscribed_at', 'last_sent'] },
  { name: 'bank_transfers', columns: ['id', 'user_sub', 'feature', 'chart_key', 'amount', 'currency', 'payer_name', 'transfer_ref', 'note', 'status', 'created_at', 'decided_at'] },
  { name: 'chart_unlocks', columns: ['user_sub', 'feature', 'chart_key', 'reference', 'amount', 'currency', 'created_at'] },
  { name: 'paystack_orders', columns: ['reference', 'user_sub', 'feature', 'chart_key', 'amount', 'currency', 'status', 'created_at'] },
];

const quote = (value) => {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`refusing to write ${value}`);
    return String(value);
  }
  if (typeof value === 'boolean') return value ? '1' : '0';
  return `'${String(value).replace(/'/g, "''")}'`;
};

/**
 * The SQL for a dump, as a string. Pure, so the test can call it without
 * touching a database.
 */
export function backupToSql(dump) {
  if (!dump || dump.schemaVersion !== 1) throw new Error('not a schemaVersion 1 backup');
  if (!dump.tables || typeof dump.tables !== 'object') throw new Error('the backup has no tables');

  const lines = [
    `-- Astraea restore, generated from a backup taken at ${dump.generatedAt || 'an unknown time'}.`,
    '-- Apply worker/schema.sql first if the database is empty.',
    '-- This empties each table before writing it: it restores a point in time.',
    'BEGIN TRANSACTION;',
  ];

  for (const table of RESTORE_TABLES) {
    const rows = dump.tables[table.name];
    if (!Array.isArray(rows)) throw new Error(`the backup has no ${table.name} table`);
    for (const row of rows) {
      for (const column of table.columns) {
        if (!Object.prototype.hasOwnProperty.call(row, column)) {
          throw new Error(`${table.name} row is missing the column ${column}`);
        }
      }
    }
    lines.push(`DELETE FROM ${table.name};`);
    for (const row of rows) {
      const values = table.columns.map((c) => quote(row[c])).join(', ');
      lines.push(`INSERT INTO ${table.name} (${table.columns.join(', ')}) VALUES (${values});`);
    }
  }

  lines.push('COMMIT;', '');
  return lines.join('\n');
}

function main() {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: node scripts/restore-backup.mjs <backup.json> > restore.sql');
    process.exit(2);
  }
  const dump = JSON.parse(readFileSync(file, 'utf8'));
  const sql = backupToSql(dump);
  const counts = RESTORE_TABLES
    .map((t) => `${t.name}: ${(dump.tables[t.name] || []).length}`)
    .join(', ');
  console.error(`restoring ${counts}`);
  process.stdout.write(sql);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
