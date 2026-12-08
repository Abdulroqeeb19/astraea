#!/usr/bin/env node
/**
 * Turns a backup from GET /api/backup into SQL for `wrangler d1 execute`:
 *
 *   node scripts/restore-backup.mjs astraea-d1-2026-12-01.json > restore.sql
 *   npx wrangler d1 execute <database> --remote --file restore.sql
 *
 * Columns come from the rows themselves, so this file never repeats the schema;
 * worker/schema.sql must exist first. It empties each table before writing it,
 * because it restores a point in time rather than merging two histories. See
 * BACKUP.md for the whole procedure.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/* JSON has no Infinity, so a number in the file is a number SQLite accepts. */
const quote = (value) => {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') return String(value);
  return `'${String(value).replace(/'/g, "''")}'`;
};

/** A table or column name from the file, or a refusal. */
const identifier = (name, kind) => {
  const text = String(name);
  if (!/^[a-z][a-z0-9_]*$/.test(text)) throw new Error(`refusing the ${kind} name ${text}`);
  return text;
};

/** The SQL for a dump, as a string. Pure, so the test can call it. */
export function backupToSql(dump) {
  if (!dump || dump.schemaVersion !== 1) throw new Error('not a schemaVersion 1 backup');
  const tables = dump.tables;
  if (!tables || typeof tables !== 'object' || !Object.keys(tables).length) {
    throw new Error('the backup has no tables');
  }

  const lines = [
    `-- Cosmoryth restore, generated from a backup taken at ${dump.generatedAt || 'an unknown time'}.`,
    '-- Apply worker/schema.sql first if the database is empty.',
    '-- This empties each table before writing it: it restores a point in time.',
    'BEGIN TRANSACTION;',
  ];

  for (const [name, rows] of Object.entries(tables)) {
    if (!Array.isArray(rows)) throw new Error(`${name} is not a list of rows`);
    const table = identifier(name, 'table');
    lines.push(`DELETE FROM ${table};`);
    for (const row of rows) {
      const columns = Object.keys(row).map((column) => identifier(column, 'column'));
      const values = columns.map((column) => quote(row[column])).join(', ');
      lines.push(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${values});`);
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
  const counts = Object.entries(dump.tables).map(([name, rows]) => `${name}: ${rows.length}`).join(', ');
  console.error(`restoring ${counts}`);
  process.stdout.write(sql);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
