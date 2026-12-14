import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNatalChart } from '../src/astro/chart.js';
import { numerology } from '../src/astro/numerology.js';
import { positionsAt } from '../src/astro/astronomy.js';
import { transitsToNatal } from '../src/astro/chart.js';
import { selectRemedies, ALL_REMEDIES } from '../src/lib/remedies.js';

function fixture() {
  const dateUTC = new Date('1990-06-15T18:32:00Z');
  const natal = buildNatalChart({ name: 'Alex Rivera', dateUTC, lat: 40.7128, lon: -74.006, offset: -4, place: 'New York, NY', houseSystem: 'placidus' });
  natal.approx = false;
  const num = numerology({ name: 'Alex Rivera', dateUTC, offset: -4, currentDate: new Date('2026-11-30T12:00:00Z') });
  const transits = transitsToNatal(natal, positionsAt(new Date('2026-11-30T12:00:00Z')), 2.5);
  return { natal, num, transits };
}

test('selection returns ranked remedies with matched triggers', () => {
  const { natal, num, transits } = fixture();
  const result = selectRemedies({ natal, num, transits, traditions: [], limit: 3 });
  assert.ok(Array.isArray(result) && result.length > 0);
  for (const r of result) {
    assert.ok(Array.isArray(r.matchedTriggers) && r.matchedTriggers.length > 0, r.id);
  }
});

test('at most three remedies per module by default', () => {
  const { natal, num, transits } = fixture();
  const result = selectRemedies({ natal, num, transits, traditions: [], limit: 3 });
  const counts = {};
  for (const r of result) counts[r.module] = (counts[r.module] || 0) + 1;
  for (const c of Object.values(counts)) assert.ok(c <= 3);
});

test('Module A has at least 10 remedies', () => {
  assert.ok(ALL_REMEDIES.filter((r) => r.module === 'A').length >= 10);
});
