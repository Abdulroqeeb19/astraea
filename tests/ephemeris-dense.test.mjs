/**
 * Dense accuracy suite: 200 instants from 1900 to 2100 for every plotted body,
 * and 40 charts across both hemispheres, the equator, the polar circle, the
 * date line and DST transitions.
 *
 * Reference: Swiss Ephemeris via swisseph-wasm (tests/fixtures/ephemeris-dense.json,
 * made by scripts/make-dense-fixture.mjs). The app uses astronomy-engine plus its
 * own Chiron and Lilith propagation, so agreement is an independent check.
 *
 * Tolerances are per body. The Moon and Chiron carry their own, because the
 * Moon moves fastest and Chiron is a two-body propagation whose error grows with
 * distance from its osculating epoch. src/data/accuracy.js is generated from the
 * same measurement, and the last test here fails if it drifts from this run.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { positionsAt, houseCusps, meanNode } from '../src/astro/astronomy.js';
import { ACCURACY } from '../src/data/accuracy.js';

const fixture = JSON.parse(
  await readFile(new URL('./fixtures/ephemeris-dense.json', import.meta.url), 'utf8'),
);

const TOLERANCE = Object.fromEntries(ACCURACY.bodies.map((b) => [b.body, b.toleranceArcsec]));
const ANGLE_TOLERANCE = ACCURACY.angles.toleranceArcsec;

const norm = (d) => ((d % 360) + 360) % 360;
const arcsec = (a, b) => ((norm(a - b) + 180) % 360 - 180) * 3600;

test('the dense fixture covers 200 instants and 40 charts', () => {
  assert.ok(fixture.instants.length >= 200, `only ${fixture.instants.length} instants`);
  assert.ok(fixture.charts.length >= 40, `only ${fixture.charts.length} charts`);
  assert.ok(fixture.bodies.length >= 13, 'every plotted body is in the fixture');
  const years = fixture.instants.map((i) => Number(i.utc.slice(0, 4)));
  assert.ok(Math.min(...years) <= 1901, 'the fixture reaches 1900');
  assert.ok(Math.max(...years) >= 2099, 'the fixture reaches 2100');
  const lats = fixture.charts.map((c) => Math.abs(c.lat));
  assert.ok(Math.min(...lats) < 2, 'a chart on the equator is included');
  assert.ok(Math.max(...lats) > 66, 'a chart beyond the polar circle is included');
  assert.ok(fixture.charts.some((c) => c.lon > 170) && fixture.charts.some((c) => c.lon < -170),
    'both sides of the date line are included');
});

test('every body stays inside its published tolerance across 1900-2100', () => {
  const worst = {};
  for (const inst of fixture.instants) {
    const at = new Date(inst.utc);
    const pos = positionsAt(at);
    const node = meanNode(at).north;
    for (const [body, ref] of Object.entries(inst.bodies)) {
      const got = body === 'NorthNode' ? node : pos[body]?.lon;
      assert.equal(typeof got, 'number', `${body} at ${inst.utc} was computed`);
      const delta = Math.abs(arcsec(got, ref.lon));
      if (!worst[body] || delta > worst[body].delta) worst[body] = { delta, utc: inst.utc };
    }
  }
  for (const [body, entry] of Object.entries(worst)) {
    assert.ok(entry.delta <= TOLERANCE[body],
      `${body} is off by ${entry.delta.toFixed(1)}" at ${entry.utc} (limit ${TOLERANCE[body]}")`);
  }
});

test('angles and cusps hold across both hemispheres, the poles and DST edges', () => {
  for (const chart of fixture.charts) {
    const h = houseCusps(new Date(chart.utc), chart.lat, chart.lon);
    /* Above the polar circle Placidus has no answer and the app says so by
       falling back to Porphyry; the reference used the fallback system there. */
    assert.equal(h.system, chart.houseSystem,
      `${chart.id} resolved to ${h.system}, reference used ${chart.houseSystem}`);
    const check = (label, actual, expected) => {
      const delta = Math.abs(arcsec(actual, expected));
      assert.ok(delta <= ANGLE_TOLERANCE,
        `${chart.id} ${label}: off by ${delta.toFixed(1)}" (limit ${ANGLE_TOLERANCE}")`);
    };
    check('Ascendant', h.asc, chart.asc);
    check('Midheaven', h.mc, chart.mc);
    for (let i = 1; i <= 12; i++) check(`cusp ${i}`, h.cusps[i], chart.cusps[i - 1]);
  }
});

test('the published accuracy table matches a fresh measurement', () => {
  assert.ok(ACCURACY.instants === fixture.instants.length, 'the table states the fixture size');
  for (const stored of ACCURACY.bodies) {
    let max = 0;
    const at = new Date();
    for (const inst of fixture.instants) {
      const when = new Date(inst.utc);
      at.setTime(when.getTime());
      const pos = positionsAt(when);
      const node = meanNode(when).north;
      const got = stored.body === 'NorthNode' ? node : pos[stored.body]?.lon;
      max = Math.max(max, Math.abs(arcsec(got, inst.bodies[stored.body].lon)));
    }
    assert.ok(Math.abs(max - stored.maxArcsec) < 0.5,
      `${stored.body}: table says ${stored.maxArcsec}", measurement says ${max.toFixed(1)}" - rerun scripts/accuracy-report.mjs`);
  }
  assert.ok(ACCURACY.library.version, 'the table names the library version it measured');
  assert.ok(ACCURACY.commit, 'the table names the commit it was measured at');
});
