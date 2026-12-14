import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_REMEDIES, validateRemedies } from '../src/lib/remedies.js';

test('all remedy records pass schema validation', () => {
  const errors = validateRemedies(ALL_REMEDIES);
  assert.deepEqual(errors, [], errors.join('\n'));
});

test('every remedy has at least one trigger', () => {
  for (const r of ALL_REMEDIES) {
    assert.ok(Array.isArray(r.triggers) && r.triggers.length > 0, r.id);
  }
});
