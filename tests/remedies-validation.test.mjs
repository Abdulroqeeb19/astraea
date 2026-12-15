import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSource, validateSources, validateRemedies } from '../src/lib/remedies.js';

function baseSource(overrides = {}) {
  return {
    id: 'src-test',
    title: 'Test source',
    url: 'https://example.com/page',
    source_type: 'reference',
    tradition: null,
    modules: ['A'],
    plain_summary: null,
    summary_status: 'none',
    status: 'needs_review',
    reviewed_by: null,
    reviewed_on: null,
    review_note: null,
    ...overrides,
  };
}

test('validateSource accepts a minimal valid record', () => {
  assert.deepEqual(validateSource(baseSource()), []);
});

test('validateSource rejects unknown source_type', () => {
  const errs = validateSource(baseSource({ source_type: 'bogus' }));
  assert.ok(errs.some((e) => /source_type/.test(e)));
});

test('validateSource rejects verified without reviewer and date', () => {
  const errs = validateSource(baseSource({ status: 'verified' }));
  assert.ok(errs.some((e) => /verified source requires/.test(e)));
});

test('validateSource rejects disputed without review_note', () => {
  const errs = validateSource(baseSource({ status: 'disputed' }));
  assert.ok(errs.some((e) => /disputed source requires/.test(e)));
});

test('validateSource rejects quote over 25 words in plain_summary', () => {
  const long = Array(26).fill('word').join(' ');
  const errs = validateSource(baseSource({ plain_summary: long }));
  assert.ok(errs.some((e) => /plain_summary must be at most 25 words/.test(e)));
});

test('validateSources rejects duplicate ids', () => {
  const a = baseSource({ id: 'dup' });
  const b = baseSource({ id: 'dup', url: 'https://example.com/other' });
  const errs = validateSources([a, b]);
  assert.ok(errs.some((e) => /duplicate source id/.test(e)));
});

test('validateRemedies rejects source_ref pointing to missing source', () => {
  const remedy = {
    id: 'r1', module: 'A', tradition: null, title: 'T', summary: 'S',
    steps: ['step one'], timing: 't', duration: 'd', effort: 'low',
    triggers: [{ type: 'aspect', a: 'Sun', b: 'Moon', aspects: ['conjunction'], maxOrb: 3 }],
    safety_notes: 'n', source_refs: [{ source_id: 'missing', supports: 'summary', step_index: null, trigger_id: null, claim_note: null, quote: null }],
    review_status: 'needs_review', tone: 'supportive',
  };
  const errs = validateRemedies([remedy], []);
  assert.ok(errs.some((e) => /missing source/.test(e)));
});

test('validateRemedies rejects invalid step_index', () => {
  const src = baseSource({ id: 's1' });
  const remedy = {
    id: 'r2', module: 'A', tradition: null, title: 'T', summary: 'S',
    steps: ['step one'], timing: 't', duration: 'd', effort: 'low',
    triggers: [{ type: 'aspect', a: 'Sun', b: 'Moon', aspects: ['conjunction'], maxOrb: 3 }],
    safety_notes: 'n', source_refs: [{ source_id: 's1', supports: 'step', step_index: 5, trigger_id: null, claim_note: null, quote: null }],
    review_status: 'needs_review', tone: 'supportive',
  };
  const errs = validateRemedies([remedy], [src]);
  assert.ok(errs.some((e) => /invalid step_index/.test(e)));
});

test('validateRemedies rejects invalid trigger_id', () => {
  const src = baseSource({ id: 's2' });
  const remedy = {
    id: 'r3', module: 'A', tradition: null, title: 'T', summary: 'S',
    steps: ['step one'], timing: 't', duration: 'd', effort: 'low',
    triggers: [{ type: 'aspect', a: 'Sun', b: 'Moon', aspects: ['conjunction'], maxOrb: 3 }],
    safety_notes: 'n', source_refs: [{ source_id: 's2', supports: 'trigger', step_index: null, trigger_id: 9, claim_note: null, quote: null }],
    review_status: 'needs_review', tone: 'supportive',
  };
  const errs = validateRemedies([remedy], [src]);
  assert.ok(errs.some((e) => /invalid trigger_id/.test(e)));
});

test('validateSource rejects quote over 15 words', () => {
  const longQuote = Array(16).fill('word').join(' ');
  const errs = validateSource(baseSource());
  // quote is on source_ref, not source; test via remedy ref quote length in validateRemedy
  const src = baseSource({ id: 's3' });
  const remedy = {
    id: 'r4', module: 'A', tradition: null, title: 'T', summary: 'S',
    steps: ['step one'], timing: 't', duration: 'd', effort: 'low',
    triggers: [{ type: 'aspect', a: 'Sun', b: 'Moon', aspects: ['conjunction'], maxOrb: 3 }],
    safety_notes: 'n', source_refs: [{ source_id: 's3', supports: 'summary', step_index: null, trigger_id: null, claim_note: null, quote: longQuote }],
    review_status: 'needs_review', tone: 'supportive',
  };
  const errs2 = validateRemedies([remedy], [src]);
  assert.ok(errs2.some((e) => /quote must be at most 15 words/.test(e)));
});
