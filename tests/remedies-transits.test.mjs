import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNatalChart } from '../src/astro/chart.js';
import { positionsAt } from '../src/astro/astronomy.js';
import { exactAspectAt } from '../src/astro/dashboard.js';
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

test('applying and separating transits report the exact instant in the right direction', () => {
  const now = new Date('2026-12-30T12:00:00Z');
  const trans = positionsAt(now);
  const sun = trans.Sun;
  const asp = { key: 'conjunction', name: 'conjunction', angle: 0 };
  const makeNatal = (lon) => ({ points: { Sun: { lon, sign: 0 } } });
  const past = exactAspectAt(
    makeNatal(sun.lon - 1),
    { transit: 'Sun', natalPoint: 'Sun', aspect: asp, orb: 1, allowOrb: 2.5, applying: false },
    trans, now,
  );
  const future = exactAspectAt(
    makeNatal(sun.lon + 1),
    { transit: 'Sun', natalPoint: 'Sun', aspect: asp, orb: 1, allowOrb: 2.5, applying: true },
    trans, now,
  );
  assert.ok(past instanceof Date, 'separating transit has an exact instant');
  assert.ok(future instanceof Date, 'applying transit has an exact instant');
  assert.ok(past < now, 'separating exact instant is before now');
  assert.ok(future > now, 'applying exact instant is after now');
  const expectedDays = 1 / Math.abs(sun.speed);
  const pastDays = (now - past) / 86400000;
  const futureDays = (future - now) / 86400000;
  assert.ok(Math.abs(pastDays - expectedDays) < 0.05, `past off by ${(pastDays - expectedDays).toFixed(3)} days`);
  assert.ok(Math.abs(futureDays - expectedDays) < 0.05, `future off by ${(futureDays - expectedDays).toFixed(3)} days`);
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