/**
 * The month risk calendar reuses the election engine, so these checks keep the
 * shape it renders honest: every day present, every score on the 0 to 100
 * scale, blocks ordered in time, and the month cached rather than rescanned on
 * every render.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNatalChart } from '../src/astro/chart.js';
import { scanRiskMonth, RISK_ACTIVITIES, scoreBand, SCORE_BANDS } from '../src/ui/risk.js';

const natal = buildNatalChart({
  name: 'Alex Rivera',
  dateUTC: new Date(Date.UTC(1990, 5, 15, 18, 32)),
  lat: 40.7128,
  lon: -74.006,
  offset: -4,
  place: 'New York, NY',
});

const month = scanRiskMonth({
  natal, y: 2026, m: 11, lat: 40.7128, lon: -74.006, tz: 'America/New_York',
});

test('the month holds every day and every risk matter', () => {
  assert.equal(month.days.length, 31);
  for (const act of RISK_ACTIVITIES) {
    assert.equal(month.byActivity[act.key].days.length, 31, `${act.key} has every day`);
  }
});

test('every day carries a score on the scale and a best hour', () => {
  for (const act of RISK_ACTIVITIES) {
    for (const day of month.byActivity[act.key].days) {
      assert.ok(day.score >= 0 && day.score <= 100, `${act.key} ${day.iso} score in range`);
      assert.match(day.bestTime, /^\d{2}:\d{2}$/, `${act.key} ${day.iso} best hour`);
      if (day.block) {
        assert.ok(day.block.start < day.block.end, `${act.key} ${day.iso} block runs forward`);
        assert.ok(day.block.hours >= 2, `${act.key} ${day.iso} block holds at least two hours`);
        assert.ok(day.block.score >= 50, `${act.key} ${day.iso} block is above the line`);
      }
    }
  }
});

test('one score scale covers every number, and the legend uses the same bands', () => {
  assert.deepEqual(SCORE_BANDS.map((b) => b.key), ['strong', 'workable', 'weak']);
  assert.equal(scoreBand(100).key, 'strong');
  assert.equal(scoreBand(70).key, 'strong');
  assert.equal(scoreBand(69).key, 'workable');
  assert.equal(scoreBand(50).key, 'workable');
  assert.equal(scoreBand(49).key, 'weak');
  assert.equal(scoreBand(0).key, 'weak');
  for (const band of SCORE_BANDS) assert.ok(band.label && band.range, `${band.key} is named`);
});

test('the best day outscores the worst, and the month is cached', () => {
  for (const act of RISK_ACTIVITIES) {
    const { bestDay, worstDay } = month.byActivity[act.key];
    assert.ok(bestDay.score >= worstDay.score, `${act.key} best day ranks first`);
  }
  const again = scanRiskMonth({
    natal, y: 2026, m: 11, lat: 40.7128, lon: -74.006, tz: 'America/New_York',
  });
  assert.equal(again, month, 'a repeat scan returns the cached month');
});
