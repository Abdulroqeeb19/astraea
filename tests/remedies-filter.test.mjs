import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterSources, groupSources } from '../src/lib/remedies.js';

const sample = [
  { id: 'a', tradition: 'islamic', modules: ['A'], source_type: 'book', status: 'needs_review' },
  { id: 'b', tradition: null, modules: ['B'], source_type: 'reference', status: 'verified' },
  { id: 'c', tradition: 'yoruba', modules: ['A', 'D'], source_type: 'scholarly', status: 'disputed' },
];

test('filterSources returns all when no filters', () => {
  assert.equal(filterSources(sample).length, 3);
});

test('filterSources combines filters', () => {
  const out = filterSources(sample, { tradition: 'islamic', module: 'A', source_type: 'book', status: 'needs_review' });
  assert.deepEqual(out.map((s) => s.id), ['a']);
});

test('filterSources filters by module', () => {
  const out = filterSources(sample, { module: 'D' });
  assert.deepEqual(out.map((s) => s.id), ['c']);
});

test('groupSources groups by tradition', () => {
  const groups = groupSources(sample, 'tradition');
  assert.ok(groups.some((g) => g.key === 'islamic'));
});

test('groupSources groups by module', () => {
  const groups = groupSources(sample, 'module');
  assert.ok(groups.length >= 2);
});
