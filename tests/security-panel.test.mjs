/**
 * The owner's security panel: it lists what the Worker reports and sends a
 * release for the address the owner picks.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSecurityPanel } from '../src/lib/security-panel.js';
import { click, resetDom, waitFor } from './helpers/app.mjs';

const BLOCKED = {
  ip: '203.0.113.9',
  strikes: 31,
  blockedUntil: new Date(Date.now() + 3 * 3600_000).toISOString(),
  reason: 'hostile responses',
  updatedAt: new Date().toISOString(),
};

/** A fetch double that records every call the panel makes. */
function stubApi({ blocked = [BLOCKED], policy } = {}) {
  const calls = [];
  global.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method || 'GET', body: options.body });
    if (String(url) !== '/api/security/ips') throw new Error(`unexpected call ${url}`);
    if ((options.method || 'GET') === 'GET') {
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, blocked, policy: policy || { strikes: 30, windowMinutes: 10, blockHours: 24 } }),
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, blocked: [] }) };
  };
  return calls;
}

test('the security panel lists blocked addresses and the policy', async () => {
  resetDom();
  stubApi();
  await openSecurityPanel();
  const list = await waitFor(() => {
    const el = document.querySelector('[data-security-list]');
    return el && el.querySelector('[data-blocked]') ? el : null;
  }, { label: 'the blocked list to render' });

  assert.match(list.textContent, /203\.0\.113\.9/);
  assert.match(list.textContent, /31 strikes/);
  assert.match(list.textContent, /3h( \d+m)? left/);
  assert.match(list.textContent, /hostile responses/);
  assert.match(document.querySelector('.modal').textContent, /30 strikes in 10 minutes blocks an address for 24 hours/);
  assert.match(document.querySelector('[data-security-count]').textContent, /1 blocked/);
});

test('releasing an address posts an unblock and repaints the list', async () => {
  resetDom();
  const calls = stubApi();
  await openSecurityPanel();
  const release = await waitFor(() => document.querySelector('[data-release]'), { label: 'the release button' });
  click(release);

  await waitFor(() => /No addresses are blocked/.test(document.querySelector('[data-security-list]').textContent), {
    label: 'the list to empty',
  });
  const post = calls.find((c) => c.method === 'POST');
  assert.ok(post, 'expected a POST to /api/security/ips');
  assert.deepEqual(JSON.parse(post.body), { ip: '203.0.113.9', action: 'unblock' });
  assert.match(document.querySelector('[data-security-count]').textContent, /0 blocked/);
});
