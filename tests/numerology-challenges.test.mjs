import { test } from 'node:test';
import assert from 'node:assert/strict';
import { numerology, challengeNumbers, karmicDebtNumbers } from '../src/astro/numerology.js';

test('challenge numbers are computed and exposed', () => {
  const n = numerology({ name: 'Ada Lovelace', dateUTC: new Date('1815-12-10T12:00:00Z'), offset: 0, currentDate: new Date('2026-11-30T12:00:00Z') });
  assert.ok(n.challenges);
  assert.equal(typeof n.challenges.first, 'number');
  assert.deepEqual(challengeNumbers({ name: 'Ada Lovelace', dateUTC: new Date('1815-12-10T12:00:00Z'), offset: 0, currentDate: new Date('2026-11-30T12:00:00Z') }), n.challenges);
});

test('karmic debt numbers are an array', () => {
  const n = numerology({ name: 'Ada Lovelace', dateUTC: new Date('1815-12-10T12:00:00Z'), offset: 0, currentDate: new Date('2026-11-30T12:00:00Z') });
  assert.ok(Array.isArray(n.karmicDebts));
  assert.deepEqual(karmicDebtNumbers({ name: 'Ada Lovelace', dateUTC: new Date('1815-12-10T12:00:00Z'), offset: 0, currentDate: new Date('2026-11-30T12:00:00Z') }), n.karmicDebts);
});
