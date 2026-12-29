import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNatalChart } from '../src/astro/chart.js';
import { numerology } from '../src/astro/numerology.js';
import { buildPlan } from '../src/lib/remedy-plan.js';

const dateUTC = new Date('1990-06-15T18:32:00Z');

function sample() {
  const natal = buildNatalChart({
    name: 'Alex Rivera', dateUTC, lat: 40.7128, lon: -74.006, offset: -4,
    place: 'New York, NY', houseSystem: 'placidus',
  });
  natal.approx = false;
  const num = numerology({ name: 'Alex Rivera', dateUTC, offset: -4, currentDate: new Date('2026-12-29T12:00:00Z') });
  return { natal, num };
}

test('passing a Pluto transit to the Sun makes the Pluto remedy match, without it does not', () => {
  const { natal, num } = sample();
  const transits = [{ transit: 'Pluto', natalPoint: 'Sun', aspect: { key: 'conjunction', name: 'Conjunction' }, orb: 1.0, strength: 0.9 }];
  const withTransits = buildPlan({ natal, num, traditionChoice: 'all', budget: 40, transits });
  const without = buildPlan({ natal, num, traditionChoice: 'all', budget: 40 });
  const withItem = withTransits.library.find((r) => r.id === 'a-pluto-personal');
  const withoutItem = without.library.find((r) => r.id === 'a-pluto-personal');
  assert.ok(withItem, 'remedy present with transits');
  assert.ok(withoutItem, 'remedy present without transits');
  assert.match(withItem.matchReason, /transit/i, 'match reason names the transit');
  assert.match(withoutItem.matchReason, /Not matched/i, 'no match without transits');
});

test('unknown birth time filters time-dependent transit targets', () => {
  const { natal, num } = sample();
  natal.approx = true;
  const transits = [
    { transit: 'Pluto', natalPoint: 'Ascendant', aspect: { key: 'conjunction', name: 'Conjunction' }, orb: 1.0, strength: 0.9 },
    { transit: 'Pluto', natalPoint: 'Sun', aspect: { key: 'conjunction', name: 'Conjunction' }, orb: 1.0, strength: 0.9 },
  ];
  // Simulate the UI filter: drop Ascendant/Midheaven when approx.
  const filtered = transits.filter((t) => !(natal.approx && (t.natalPoint === 'Ascendant' || t.natalPoint === 'Midheaven')));
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].natalPoint, 'Sun');
  const plan = buildPlan({ natal, num, traditionChoice: 'all', budget: 40, transits: filtered });
  assert.ok(plan.library.find((r) => r.id === 'a-pluto-personal'));
});