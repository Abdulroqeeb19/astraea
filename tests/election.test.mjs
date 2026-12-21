/**
 * The Best-dates catalogue.
 *
 * Every activity is data the search trusts: a missing house, an unknown
 * significator, a Moon-sign index outside the zodiac or a category the picker
 * does not render would quietly produce a wrong or empty search. This checks
 * the shape of all of them, and that the engine can judge a moment for each.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVITIES, CATEGORIES, activityByKey, evaluateMoment } from '../src/astro/election.js';
import { buildNatalChart } from '../src/astro/chart.js';
import { PLANETS } from '../src/data/content.js';

const BODIES = new Set(Object.keys(PLANETS));
const PHASES = new Set(['waxing', 'waning', 'any']);
const isSignList = (v) => Array.isArray(v) && v.every((s) => Number.isInteger(s) && s >= 0 && s <= 11);

test('every Best-dates activity carries the fields the search reads', () => {
  assert.ok(ACTIVITIES.length >= 18, `only ${ACTIVITIES.length} activities are configured`);
  for (const removed of ['investment', 'lottery-ticket', 'casino-gambling', 'sports-betting']) {
    assert.equal(activityByKey(removed).key === removed, false, `${removed} is withdrawn`);
  }
  assert.equal(CATEGORIES.includes('Chance'), false, 'no betting category remains');

  const seen = new Set();
  for (const a of ACTIVITIES) {
    assert.match(a.key, /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/, `${a.key} is not a readable key`);
    assert.ok(!seen.has(a.key), `${a.key} is configured twice`);
    seen.add(a.key);

    assert.ok(typeof a.label === 'string' && a.label.length >= 4, `${a.key} needs a label`);
    assert.ok(CATEGORIES.includes(a.category), `${a.key} sits in a category the picker never renders`);

    assert.ok(Number.isInteger(a.house) && a.house >= 1 && a.house <= 12, `${a.key} has house ${a.house}`);
    assert.ok(Array.isArray(a.sig) && a.sig.length > 0, `${a.key} names no significator`);
    for (const body of a.sig) {
      assert.ok(BODIES.has(body), `${a.key} names ${body}, which is not a body the engine computes`);
    }

    assert.ok(isSignList(a.moonGood) && a.moonGood.length > 0, `${a.key} favours no Moon sign`);
    assert.ok(isSignList(a.moonAvoid), `${a.key} has a malformed moonAvoid list`);
    const contradictory = a.moonGood.filter((s) => a.moonAvoid.includes(s));
    assert.deepEqual(contradictory, [], `${a.key} both favours and avoids sign ${contradictory[0]}`);

    assert.ok(PHASES.has(a.phase), `${a.key} asks for phase "${a.phase}"`);
    assert.ok(typeof a.needs === 'string' && a.needs.length > 10, `${a.key} states no reason to search`);
    if ('contract' in a) assert.equal(typeof a.contract, 'boolean', `${a.key} contract is not a boolean`);

    assert.equal(activityByKey(a.key), a, `${a.key} does not resolve back to itself`);
  }
});

test('the engine judges a moment for every activity', () => {
  const natal = buildNatalChart({
    name: 'Fixture',
    dateUTC: new Date(Date.UTC(1990, 5, 15, 13, 32)),
    lat: 40.7128, lon: -74.006, offset: -4, place: 'New York', houseSystem: 'placidus',
  });
  const dateUTC = new Date(Date.UTC(2026, 11, 20, 18, 40));
  const dateLocal = new Date(2026, 11, 20, 19, 40);

  for (const activity of ACTIVITIES) {
    const ev = evaluateMoment({
      natal, activity, dateUTC, dateLocal, lat: 6.45, lon: 3.39, offset: 1, ingress: null,
    });
    assert.ok(Number.isFinite(ev.score), `${activity.key} produced no score`);
    assert.ok(ev.score >= 0 && ev.score <= 100, `${activity.key} scored ${ev.score}`);
    assert.ok(Array.isArray(ev.parts), `${activity.key} produced no reasoning list`);
    assert.ok(ev.houses.moon >= 1 && ev.houses.moon <= 12, `${activity.key} placed the Moon in house ${ev.houses.moon}`);
    assert.ok(Number.isInteger(ev.houseSign) && ev.houseSign >= 0 && ev.houseSign <= 11,
      `${activity.key} put the house of the matter in sign ${ev.houseSign}`);
  }
});
