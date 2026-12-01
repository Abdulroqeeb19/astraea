/**
 * The backup path: who may take an export, what it contains, and whether the
 * file it produces actually restores.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from '../worker/api.js';
import { validBackupToken, backupDump, BACKUP_TABLES } from '../worker/backup.js';
import { backupToSql } from '../scripts/restore-backup.mjs';

const TOKEN = 'b'.repeat(48);

const dump = {
  schemaVersion: 1,
  generatedAt: '2026-12-01T02:17:04.512Z',
  tables: {
    subscribers: [{
      id: 's1', email: 'ada@example.com', token: 'unsub-1', confirm_token: null,
      profile: '{"name":"Ada","date":"1990-06-15"}', created_at: '2026-11-01T00:00:00.000Z',
      confirmed_at: '2026-11-01T00:01:00.000Z', unsubscribed_at: null, last_sent: null,
    }],
    bank_transfers: [{
      id: 't1', user_sub: 'u1', feature: 'analysis', chart_key: 'key-1', amount: 650000,
      currency: 'NGN', payer_name: "Ada O'Brien", transfer_ref: 'TRX-1', note: null,
      status: 'pending', created_at: '2026-11-30T00:00:00.000Z', decided_at: null,
    }],
    chart_unlocks: [],
    paystack_orders: [{
      reference: 'ASTRAEA-analysis-1', user_sub: 'u1', feature: 'analysis', chart_key: 'key-1',
      amount: 650000, currency: 'NGN', status: 'success', created_at: '2026-11-30T00:00:00.000Z',
    }],
  },
};

const stubDb = (byTable) => ({
  prepare(sql) {
    const table = BACKUP_TABLES.find((name) => sql.includes(`FROM ${name}`));
    return { async all() { return { results: byTable[table] || [] }; } };
  },
});

const call = (env, path, headers = {}) => handleApi(
  new Request(`https://astraea.test${path}`, { headers }),
  env,
  new URL(`https://astraea.test${path}`),
  { user: async () => null, sameOrigin: () => false },
);

test('the backup token is compared exactly, and an empty secret never matches', () => {
  assert.equal(validBackupToken(TOKEN, TOKEN), true);
  assert.equal(validBackupToken(TOKEN, `${TOKEN.slice(0, -1)}c`), false);
  assert.equal(validBackupToken(TOKEN, TOKEN.slice(0, 47)), false);
  assert.equal(validBackupToken(TOKEN, ''), false);
  assert.equal(validBackupToken('', ''), false);
});

test('the export copies the four tables and nothing disposable', async () => {
  const out = await backupDump({ DB: stubDb({ subscribers: dump.tables.subscribers }) });
  assert.equal(out.schemaVersion, 1);
  assert.deepEqual(Object.keys(out.tables).sort(), [...BACKUP_TABLES].sort());
  assert.equal(out.tables.subscribers[0].email, 'ada@example.com');
  assert.deepEqual(out.tables.chart_unlocks, [], 'an empty table is an empty list, not a missing one');
});

test('the route is closed without a token, refuses a wrong one and never caches', async () => {
  const closed = await call({ DB: stubDb({}) }, '/api/backup');
  assert.equal(closed.status, 503);
  assert.match((await closed.json()).error, /BACKUP_TOKEN/);

  const wrong = await call({ DB: stubDb({}), BACKUP_TOKEN: TOKEN }, '/api/backup', { authorization: 'Bearer nope' });
  assert.equal(wrong.status, 401);

  const env = { DB: stubDb(dump.tables), BACKUP_TOKEN: TOKEN };
  const ok = await call(env, '/api/backup', { authorization: `Bearer ${TOKEN}` });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Object.keys((await ok.json()).tables).sort(), [...BACKUP_TABLES].sort());

  const post = await handleApi(
    new Request('https://astraea.test/api/backup', { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` } }),
    env,
    new URL('https://astraea.test/api/backup'),
    { user: async () => null, sameOrigin: () => false },
  );
  assert.equal(post.status, 405);
});

test('the restore file empties each table, escapes quotes and refuses what it cannot trust', () => {
  const sql = backupToSql(dump);
  for (const table of BACKUP_TABLES) {
    assert.ok(sql.includes(`DELETE FROM ${table};`), `${table} is emptied before restore`);
  }
  assert.ok(!sql.includes('INSERT INTO chart_unlocks'), 'an empty table is only emptied');
  assert.match(sql, /INSERT INTO subscribers \(id, email, token, confirm_token, profile, created_at, confirmed_at, unsubscribed_at, last_sent\)/);
  assert.match(sql, /'Ada O''Brien'/, 'an apostrophe is doubled, not dropped');
  assert.match(sql, /650000/, 'a number is written unquoted');
  assert.match(sql, /NULL/, 'a missing value is NULL');

  assert.throws(() => backupToSql({}), /schemaVersion/);
  assert.throws(() => backupToSql({ schemaVersion: 2, tables: {} }), /schemaVersion/);
  assert.throws(() => backupToSql({ schemaVersion: 1, tables: {} }), /no tables/);
  assert.throws(() => backupToSql({ schemaVersion: 1, tables: { 'drop table x': [] } }), /refusing the table name/);
  assert.throws(
    () => backupToSql({ schemaVersion: 1, tables: { subscribers: [{ 'id; DROP': 1 }] } }),
    /refusing the column name/,
  );
});
