import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePlanImport, sanitizePlanState } from '../src/ui/remedies.js';

test('plan import round-trips dismissed, slots, budget, checks, notes, skips, reviews and savedAt', () => {
  const state = {
    dismissed: ['p-sun', 'sun-visibility'],
    slots: { Mars: 'b-house-6' },
    budget: 20,
    checks: { 'p-sun:1': true, 'p-sun:2': false },
    notes: { 'p-sun:1': 'felt calm' },
    skips: { 'p-sun:3': 'too tired' },
    reviews: { '7': 'helped', '40': 'kept it' },
    savedAt: '2026-01-01',
  };
  const parsed = parsePlanImport(JSON.stringify(state));
  assert.deepEqual(parsed, state);
});

test('plan import rejects invalid JSON and non-object input', () => {
  assert.equal(parsePlanImport('not json'), null);
  assert.equal(parsePlanImport('[]'), null);
  assert.equal(parsePlanImport('42'), null);
  assert.equal(parsePlanImport('null'), null);
});

test('plan import sanitizes unknown fields and bad values', () => {
  const parsed = parsePlanImport(JSON.stringify({
    dismissed: ['a', 5, null],
    slots: { Mars: 'x', Sun: 7 },
    budget: 999,
    checks: 'nope',
    notes: { 'a:1': 5 },
    skips: null,
    reviews: { 7: 3 },
    savedAt: 123,
    extra: 'ignored',
  }));
  assert.ok(parsed);
  assert.deepEqual(parsed.dismissed, ['a']);
  assert.deepEqual(parsed.slots, { Mars: 'x' });
  assert.equal(parsed.budget, 40);
  assert.deepEqual(parsed.checks, {});
  assert.deepEqual(parsed.notes, { 'a:1': 5 });
  assert.deepEqual(parsed.skips, {});
  assert.deepEqual(parsed.reviews, { 7: 3 });
  assert.equal(parsed.savedAt, '');
});

test('sanitizePlanState returns null for non-objects', () => {
  assert.equal(sanitizePlanState(null), null);
  assert.equal(sanitizePlanState([]), null);
  assert.equal(sanitizePlanState('x'), null);
});