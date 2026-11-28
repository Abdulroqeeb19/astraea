/**
 * Accuracy harness: computed positions, angles and house cusps are compared with
 * reference ephemeris values within a stated tolerance, so a change that quietly
 * bends the math fails CI instead of shipping.
 *
 * Reference: Swiss Ephemeris (tests/fixtures/ephemeris-reference.json, made by
 * scripts/make-ephemeris-fixture.mjs). The app uses astronomy-engine, so the two
 * implementations are independent.
 *
 * Tolerances are deliberately tighter than any real disagreement we measured
 * (planets under 20", angles and cusps under 10") but loose enough to absorb
 * library version updates. The tolerances are in arcseconds of longitude.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { positionsAt, houseCusps } from '../src/astro/astronomy.js';

const PLANET_ARCSEC = 60;
const ANGLE_ARCSEC = 30;

const fixture = JSON.parse(
  await readFile(new URL('./fixtures/ephemeris-reference.json', import.meta.url), 'utf8'),
);

/** Signed difference a-b on the circle, in arcseconds. */
function arcsec(a, b) {
  return (((norm(a - b) + 180) % 360) - 180) * 3600;
}
const norm = (d) => ((d % 360) + 360) % 360;
const abs = (v) => Math.abs(v);

/** A readable position for failure messages, e.g. 17°24' of Aries. */
function clock(lon) {
  const l = norm(lon);
  const sign = Math.floor(l / 30);
  const within = l - sign * 30;
  const deg = Math.floor(within);
  const min = Math.floor((within - deg) * 60);
  return `${String(deg).padStart(2, '0')}°${String(min).padStart(2, '0')}' of sign ${sign}`;
}

function assertArcsec(label, actual, expected, limit) {
  const delta = arcsec(actual, expected);
  const detail = `${label}: computed ${actual.toFixed(5)} (${clock(actual)}), ` +
    `reference ${expected.toFixed(5)} (${clock(expected)}), ` +
    `off by ${abs(delta).toFixed(1)}" (limit ${limit}")`;
  assert.ok(abs(delta) <= limit, detail);
}

test('the reference fixture is complete', () => {
  assert.ok(fixture.cases.length >= 4, 'several reference instants are needed');
  for (const entry of fixture.cases) {
    assert.equal(Object.keys(entry.planets).length, 10, `${entry.id} carries ten planets`);
    assert.equal(entry.cusps.length, 12, `${entry.id} carries twelve cusps`);
    for (const key of ['asc', 'mc']) {
      assert.equal(typeof entry[key], 'number', `${entry.id} carries ${key}`);
    }
  }
});

for (const entry of fixture.cases) {
  test(`positions for ${entry.id} match the reference ephemeris`, () => {
    const positions = positionsAt(new Date(entry.utc));
    for (const [body, expected] of Object.entries(entry.planets)) {
      assert.ok(positions[body], `${entry.id}: ${body} was computed`);
      assertArcsec(`${entry.id} ${body}`, positions[body].lon, expected, PLANET_ARCSEC);
    }
  });

  test(`retrograde flags for ${entry.id} match the reference`, () => {
    const positions = positionsAt(new Date(entry.utc));
    const retro = Object.keys(entry.planets).filter((body) => positions[body].retro).sort();
    assert.deepEqual(retro, [...entry.retro].sort(),
      `${entry.id}: retrograde bodies drifted from the reference`);
  });

  test(`ascendant, midheaven and cusps for ${entry.id} match the reference`, () => {
    const houses = houseCusps(new Date(entry.utc), entry.lat, entry.lon);
    assert.equal(houses.system, entry.houseSystem,
      `${entry.id}: the app resolved to ${houses.system}, the reference used ${entry.houseSystem}`);
    assertArcsec(`${entry.id} Ascendant`, houses.asc, entry.asc, ANGLE_ARCSEC);
    assertArcsec(`${entry.id} Midheaven`, houses.mc, entry.mc, ANGLE_ARCSEC);
    for (let i = 1; i <= 12; i++) {
      assertArcsec(`${entry.id} cusp ${i}`, houses.cusps[i], entry.cusps[i - 1], ANGLE_ARCSEC);
    }
  });
}
