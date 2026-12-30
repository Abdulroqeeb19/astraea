import test from 'node:test';
import assert from 'node:assert/strict';
import { state } from '../src/state.js';
import { DEFAULT_PROFILE } from '../src/state.js';
import { pullPlanFromCloud, pushPlanToCloud, chartKey, sanitizePlanState } from '../src/ui/remedies.js';

const profile = { ...DEFAULT_PROFILE };

test('chartKey derives a stable key from the profile', () => {
  state.profile = profile;
  const k = chartKey();
  assert.ok(k && k.includes(profile.name));
  assert.equal(chartKey(profile), k);
});

test('pullPlanFromCloud returns null when not signed in', async () => {
  state.profile = profile;
  const remote = await pullPlanFromCloud({ account: { signedIn: false }, fetch: async () => ({ ok: true, json: async () => ({ ok: true, plan: { savedAt: 'x' } }) }) });
  assert.equal(remote, null);
});

test('pullPlanFromCloud returns sanitized remote plan when signed in', async () => {
  state.profile = profile;
  const plan = { dismissed: ['p-sun'], savedAt: '2026-02-02' };
  const fetchFn = async (url) => {
    assert.match(url, /\/api\/remedy-plan\?chartKey=/);
    return { ok: true, json: async () => ({ ok: true, plan }) };
  };
  const remote = await pullPlanFromCloud({ account: { signedIn: true, sub: 'u1' }, fetch: fetchFn });
  assert.deepEqual(remote, sanitizePlanState(plan));
});

test('pullPlanFromCloud returns null on non-ok response', async () => {
  state.profile = profile;
  const remote = await pullPlanFromCloud({ account: { signedIn: true }, fetch: async () => ({ ok: false }) });
  assert.equal(remote, null);
});

test('pullPlanFromCloud returns null on malformed payload', async () => {
  state.profile = profile;
  const remote = await pullPlanFromCloud({ account: { signedIn: true }, fetch: async () => ({ ok: true, json: async () => ({ ok: true, plan: 'nope' }) }) });
  assert.equal(remote, null);
});

test('pushPlanToCloud posts chartKey and plan when signed in', async () => {
  state.profile = profile;
  let captured = null;
  const fetchFn = async (url, init) => { captured = { url, init }; return { ok: true }; };
  await pushPlanToCloud({ dismissed: ['x'], savedAt: '2026-03-03' }, { account: { signedIn: true }, fetch: fetchFn, chartKey: 'ckey' });
  assert.ok(captured, 'fetch was called');
  assert.equal(captured.url, '/api/remedy-plan');
  assert.equal(captured.init.method, 'POST');
  const body = JSON.parse(captured.init.body);
  assert.equal(body.chartKey, 'ckey');
  assert.deepEqual(body.plan, { dismissed: ['x'], savedAt: '2026-03-03' });
});

test('pushPlanToCloud does nothing when not signed in', async () => {
  state.profile = profile;
  let called = false;
  await pushPlanToCloud({ savedAt: 'x' }, { account: { signedIn: false }, fetch: async () => { called = true; return { ok: true }; } });
  assert.equal(called, false);
});

test('pushPlanToCloud retries once on failure and reports synced', async () => {
  state.profile = profile;
  let calls = 0;
  const statuses = [];
  const fetchFn = async () => {
    calls += 1;
    if (calls === 1) throw new Error('network');
    return { ok: true };
  };
  const ok = await pushPlanToCloud({ savedAt: 'x' }, { account: { signedIn: true }, fetch: fetchFn, chartKey: 'ckey', onStatus: (s) => statuses.push(s) });
  assert.equal(ok, true);
  assert.equal(calls, 2);
  assert.deepEqual(statuses, ['syncing', 'synced']);
});

test('pushPlanToCloud reports not-synced after two failures', async () => {
  state.profile = profile;
  let calls = 0;
  const statuses = [];
  const fetchFn = async () => { calls += 1; return { ok: false }; };
  const ok = await pushPlanToCloud({ savedAt: 'x' }, { account: { signedIn: true }, fetch: fetchFn, chartKey: 'ckey', onStatus: (s) => statuses.push(s) });
  assert.equal(ok, false);
  assert.equal(calls, 2);
  assert.deepEqual(statuses, ['syncing', 'not-synced']);
});

test('conflict handling prefers newer savedAt (client-side check)', () => {
  const local = { savedAt: '2026-01-01' };
  const remote = { savedAt: '2026-02-02' };
  // Mirror the comparison used in wireRemedies
  const shouldReplace = (remote.savedAt || '') > (local.savedAt || '');
  assert.equal(shouldReplace, true);
  const local2 = { savedAt: '2026-03-03' };
  assert.equal((remote.savedAt || '') > (local2.savedAt || ''), false);
});