/**
 * The digest loop, with storage and delivery injected: the same code path the
 * Worker runs once a day.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { runDigest, computeDigest, decidingReason } from '../worker/digest.js';

const PROFILE = {
  name: 'Alex Rivera', date: '1990-06-15', time: '14:32',
  lat: 40.7128, lon: -74.006, offset: -4, place: 'New York, NY',
  timezone: 'America/New_York', dayTimezone: 'America/New_York', houseSystem: 'placidus',
};

const sub = (over = {}) => ({
  id: 's1', email: 'a@example.com', token: 'tok', profile: PROFILE,
  confirmedAt: '2026-01-01T00:00:00.000Z', unsubscribedAt: null, lastSent: null, ...over,
});

/* Noon UTC is already 06:00 in New York, so the hour gate is open. */
const NOON = new Date('2026-11-28T12:00:00Z');

function harness(subscribers) {
  const sent = [];
  const saved = [];
  return {
    sent,
    saved,
    deps: {
      subscribers,
      when: NOON,
      save: async (s, patch) => { saved.push([s.id, patch]); },
      send: async (msg) => { sent.push(msg); return { delivered: true, id: 'x' }; },
      appUrl: 'https://astraea.test',
      digestHour: 6,
      log: { log() {}, error() {} },
    },
  };
}

test('the digest mails one confirmed subscriber and records the day', async () => {
  const h = harness([sub()]);
  const report = await runDigest(h.deps);
  assert.deepEqual(report, { sent: 1, skipped: 0, failed: 0 });
  assert.equal(h.sent.length, 1);
  assert.match(h.sent[0].subject, /Nov/);
  assert.match(h.sent[0].headers['List-Unsubscribe'], /https:\/\/astraea\.test\/api\/unsubscribe\?t=tok/);
  assert.equal(h.saved.length, 1);
  assert.equal(h.saved[0][1].lastSent, '2026-11-28');
});

test('a subscriber already sent today is skipped', async () => {
  const h = harness([sub({ lastSent: '2026-11-28' })]);
  const report = await runDigest(h.deps);
  assert.deepEqual(report, { sent: 0, skipped: 1, failed: 0 });
  assert.equal(h.sent.length, 0);
});

test('force overrides both the day and the hour', async () => {
  const h = harness([sub({ lastSent: '2026-11-28' })]);
  const report = await runDigest({ ...h.deps, when: new Date('2026-11-28T01:00:00Z'), force: true });
  assert.equal(report.sent, 1);
});

test('before the digest hour nothing goes out', async () => {
  const h = harness([sub()]);
  const report = await runDigest({ ...h.deps, when: new Date('2026-11-28T05:00:00Z') });
  assert.deepEqual(report, { sent: 0, skipped: 1, failed: 0 });
});

test('unconfirmed and unsubscribed rows are skipped, a failed send is counted', async () => {
  const h = harness([
    sub({ id: 'a', confirmedAt: null }),
    sub({ id: 'b', email: 'b@example.com', unsubscribedAt: '2026-02-01T00:00:00.000Z' }),
  ]);
  const report = await runDigest(h.deps);
  assert.deepEqual(report, { sent: 0, skipped: 2, failed: 0 });

  const failing = harness([sub({ id: 'c' })]);
  failing.deps.send = async () => { throw new Error('smtp is down'); };
  const bad = await runDigest(failing.deps);
  assert.deepEqual(bad, { sent: 0, skipped: 0, failed: 1 });
});

test('the deciding reason matches the day colour', () => {
  const day = computeDigest(PROFILE, NOON).day;
  const reason = decidingReason(day);
  assert.ok(reason && typeof reason.text === 'string');
  if (day.color === 'red') assert.ok(Math.sign(reason.delta) === -1);
  if (day.color === 'green') assert.ok(Math.sign(reason.delta) === 1);
});
