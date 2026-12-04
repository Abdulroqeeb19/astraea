/**
 * The reference schema and the migrations must describe the same database.
 *
 * They drifted once: a restore into a freshly created database failed because
 * `worker/schema.sql` was missing the columns later migrations added. This test
 * makes the same drift fail in CI instead of during an incident.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MIGRATIONS } from '../worker/migrate.js';

const schema = readFileSync(new URL('../worker/schema.sql', import.meta.url), 'utf8');

test('every migration runs against the reference schema', () => {
  for (const migration of MIGRATIONS) {
    for (const statement of migration.up) {
      const column = statement.match(/ADD COLUMN (\w+)/);
      if (column) {
        assert.match(
          schema,
          new RegExp(`\\b${column[1]}\\b`),
          `schema.sql is missing ${column[1]} from migration ${migration.version} (${migration.name})`,
        );
      }
      const table = statement.match(/CREATE TABLE IF NOT EXISTS (\w+)/);
      if (table) {
        assert.match(
          schema,
          new RegExp(`CREATE TABLE IF NOT EXISTS ${table[1]} `),
          `schema.sql is missing table ${table[1]} from migration ${migration.version}`,
        );
      }
    }
  }
});

test('the restore path has every column a backup writes', () => {
  /* The backup export writes whole rows, so an INSERT built from them needs
     every column the Worker can set. */
  for (const column of ['last_sent', 'last_sent_at', 'last_failed_at', 'last_error']) {
    assert.match(schema, new RegExp(`\\b${column}\\b`), `schema.sql is missing ${column}`);
  }
  assert.match(schema, /CREATE TABLE IF NOT EXISTS schema_migrations/);
});
