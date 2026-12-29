import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handleApi } from '../worker/api.js';

function d1() {
  const db = new DatabaseSync(':memory:');
  return {
    db,
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...bound) { args = bound; return stmt; },
        async first() { return db.prepare(sql).get(...args) ?? null; },
        async all() { return { results: db.prepare(sql).all(...args) }; },
        async run() { db.prepare(sql).run(...args); return { success: true }; },
      };
      return stmt;
    },
  };
}

const env = () => ({ DB: d1() });
const user = { sub: 'u1' };
const ctx = { user: async () => user, sameOrigin: () => true };

test('GET returns null when no plan saved', async () => {
  const e = env();
  const res = await handleApi(
    new Request('https://astraea.test/api/remedy-plan?chartKey=ck', { method: 'GET' }),
    e, new URL('https://astraea.test/api/remedy-plan?chartKey=ck'), ctx,
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.plan, null);
});

test('POST saves and GET returns the plan', async () => {
  const e = env();
  const plan = { dismissed: ['p-sun'], savedAt: '2026-02-02', budget: 20 };
  const post = await handleApi(
    new Request('https://astraea.test/api/remedy-plan', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chartKey: 'ck', plan }),
    }),
    e, new URL('https://astraea.test/api/remedy-plan'), ctx,
  );
  assert.equal(post.status, 200);
  const get = await handleApi(
    new Request('https://astraea.test/api/remedy-plan?chartKey=ck', { method: 'GET' }),
    e, new URL('https://astraea.test/api/remedy-plan?chartKey=ck'), ctx,
  );
  const body = await get.json();
  assert.deepEqual(body.plan, plan);
  assert.ok(body.updatedAt);
});

test('POST without chartKey returns 400', async () => {
  const e = env();
  const res = await handleApi(
    new Request('https://astraea.test/api/remedy-plan', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ plan: { savedAt: 'x' } }),
    }),
    e, new URL('https://astraea.test/api/remedy-plan'), ctx,
  );
  assert.equal(res.status, 400);
});

test('GET without sign-in returns 401', async () => {
  const e = env();
  const res = await handleApi(
    new Request('https://astraea.test/api/remedy-plan?chartKey=ck', { method: 'GET' }),
    e, new URL('https://astraea.test/api/remedy-plan?chartKey=ck'),
    { user: async () => null, sameOrigin: () => true },
  );
  assert.equal(res.status, 401);
});

test('POST cross-origin is refused', async () => {
  const e = env();
  const res = await handleApi(
    new Request('https://astraea.test/api/remedy-plan', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chartKey: 'ck', plan: { savedAt: 'x' } }),
    }),
    e, new URL('https://astraea.test/api/remedy-plan'),
    { user: async () => user, sameOrigin: () => false },
  );
  assert.equal(res.status, 403);
});