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

test('module B data has no forbidden medical terms', () => {
  const forbidden = /diagnos|cure|treat|dosage|supplement|herb|stop taking/i;
  const b = ALL_REMEDIES.filter((r) => r.module === 'B');
  for (const r of b) {
    const text = JSON.stringify(r).toLowerCase();
    assert.ok(!forbidden.test(text), `${r.id} contains a forbidden term`);
  }
});

test('module B has at least 10 remedies', () => {
  assert.ok(ALL_REMEDIES.filter((r) => r.module === 'B').length >= 10);
});

test('module C has at least 10 remedies', () => {
  assert.ok(ALL_REMEDIES.filter((r) => r.module === 'C').length >= 10);
});

test('module D has at least 8 remedies per tradition', () => {
  for (const t of ['islamic', 'christian', 'yoruba', 'igbo']) {
    const n = ALL_REMEDIES.filter((r) => r.module === 'D' && r.tradition === t).length;
    assert.ok(n >= 8, `${t} has ${n}`);
  }
});

test('every remedy has at least one source ref', () => {
  for (const r of ALL_REMEDIES) {
    assert.ok(Array.isArray(r.source_refs) && r.source_refs.length > 0, r.id);
  }
});
