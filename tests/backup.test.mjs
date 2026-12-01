/**
 * The backup path: who may take an export, what it contains, and whether the
 * file it produces actually restores.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from '../worker/api.js';
import { validBackupToken, bearerToken, backupDump, BACKUP_TABLES } from '../worker/backup.js';
import { backupToSql } from '../scripts/restore-backup.mjs';

const TOKEN = 'b'.repeat(48);

const dump = {
  schemaVersion: 1,
  generatedAt: '2026-12-01T02:17:04.512Z',
  counts: { subscribers: 1, bank_transfers: 1, chart_unlocks: 1, paystack_orders: 1 },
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
    chart_unlocks: [{
      user_sub: 'u1', feature: 'analysis', chart_key: 'key-1', reference: 'ASTRAEA-analysis-1',
      amount: 650000, currency: 'NGN', created_at: '2026-11-30T00:00:00.000Z',
    }],
    paystack_orders: [{
      reference: 'ASTRAEA-analysis-1', user_sub: 'u1', feature: 'analysis', chart_key: 'key-1',
      amount: 650000, currency: 'NGN', status: 'success', created_at: '2026-11-30T00:00:00.000Z',
    }],
  },
};

const stubDb = (byTable) => ({
  prepare(sql) {
    const table = BACKUP_TABLES.map((t) => t.name).find((name) => sql.includes(`FROM ${name}`));
    return { async all() { return { results: byTable[table] || [] }; } };
  },
});

const request = (path, headers = {}) => new Request(`https://astraea.test${path}`, { headers });
const call = (env, path, headers) => handleApi(request(path, headers), env, new URL(`https://astraea.test${path}`), {
  user: async () => null, sameOrigin: () => false,
});

test('the backup token is compared exactly and in constant time', () => {
  assert.equal(validBackupToken(TOKEN, TOKEN), true);
  assert.equal(validBackupToken(TOKEN, `${TOKEN.slice(0, -1)}c`), false);
  assert.equal(validBackupToken(TOKEN, TOKEN.slice(0, 47)), false);
  assert.equal(validBackupToken(TOKEN, ''), false);
  assert.equal(validBackupToken('', ''), false, 'an empty secret must never match');
  assert.equal(validBackupToken(undefined, 'anything'), false);
});

test('the token is read from a Bearer header and nothing else', () => {
  assert.equal(bearerToken(request('/api/backup', { authorization: `Bearer ${TOKEN}` })), TOKEN);
  assert.equal(bearerToken(request('/api/backup', { authorization: `bearer ${TOKEN}` })), TOKEN);
  assert.equal(bearerToken(request('/api/backup')), '');
});

test('the export includes every backed-up table and nothing disposable', async () => {
  const env = { DB: stubDb({ subscribers: dump.tables.subscribers }) };
  const out = await backupDump(env);
  assert.equal(out.schemaVersion, 1);
  assert.deepEqual(Object.keys(out.tables).sort(), ['bank_transfers', 'chart_unlocks', 'paystack_orders', 'subscribers']);
  assert.equal(out.counts.subscribers, 1);
  assert.equal(out.tables.subscribers[0].email, 'ada@example.com');
  assert.equal(out.tables.chart_unlocks.length, 0, 'an empty table is an empty list, not a missing one');
  assert.equal('security_ips' in out.tables, false, 'a stale IP block is not restored');
  assert.equal('rate_limits' in out.tables, false);
});

test('the route is closed without a token, refuses a wrong one and never caches', async () => {
  const closed = await call({ DB: stubDb({}) }, '/api/backup');
  assert.equal(closed.status, 503);
  assert.match((await closed.json()).error, /BACKUP_TOKEN/);

  const wrong = await call({ DB: stubDb({}), BACKUP_TOKEN: TOKEN }, '/api/backup', { authorization: 'Bearer nope' });
  assert.equal(wrong.status, 401);

  const ok = await call(
    { DB: stubDb(dump.tables), BACKUP_TOKEN: TOKEN },
    '/api/backup',
    { authorization: `Bearer ${TOKEN}` },
  );
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  assert.match(ok.headers.get('content-disposition'), /astraea-d1-2026-12-01\.json/);
  const body = await ok.json();
  assert.equal(body.counts.paystack_orders, 1);
  assert.equal(body.tables.bank_transfers[0].transfer_ref, 'TRX-1');
});

test('the restore file empties each table, escapes quotes and refuses a partial dump', () => {
  const sql = backupToSql(dump);
  assert.match(sql, /BEGIN TRANSACTION;/);
  assert.match(sql, /COMMIT;/);
  for (const table of ['subscribers', 'bank_transfers', 'chart_unlocks', 'paystack_orders']) {
    assert.ok(sql.includes(`DELETE FROM ${table};`), `${table} is emptied before restore`);
    assert.ok(sql.includes(`INSERT INTO ${table} (`), `${table} is written back`);
  }
  assert.match(sql, /'Ada O''Brien'/, 'an apostrophe is doubled, not dropped');
  assert.match(sql, /650000/, 'a number is written unquoted');
  assert.match(sql, /NULL/, 'a missing value is NULL');

  assert.throws(() => backupToSql({}), /schemaVersion/);
  assert.throws(() => backupToSql({ schemaVersion: 2, tables: {} }), /schemaVersion/);
  const broken = structuredClone(dump);
  delete broken.tables.bank_transfers[0].transfer_ref;
  assert.throws(() => backupToSql(broken), /transfer_ref/);
});
