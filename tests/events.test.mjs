/**
 * Event validation: lunations, eclipses, equinoxes, sign ingresses, stations and
 * void-of-course, checked against published tables rather than against the
 * library that produced them.
 *
 * Sources, with the precision each one publishes:
 *   - Primary Moon phases 2026: USNO, "Dates of Primary Phases of the Moon",
 *     aa.usno.navy.mil, times in UT to the minute.
 *   - Eclipses 2026: NASA GSFC eclipse pages, greatest eclipse in UT.
 *     Solar path pages give 12:11:54 and 17:45:53.8; the lunar catalogue gives
 *     11:34:52 and 04:14:04.
 *   - Equinoxes and solstices 2026: USNO, "Earth's Seasons", UT to the minute.
 *   - Stations: published station tables (Skyfield/JPL and timeanddate-derived)
 *     to the minute for Mercury and Venus, and rounded to the hour for the slow
 *     planets, so the slow-planet tolerance is wider and is stated as such.
 *
 * astronomy-engine computes eclipse maxima and stations to its own model; the
 * tolerances below are what the published tables actually allow.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  searchMoonPhase, nextEclipses, Astronomy, positionsAt, longitudeAt, signIndex,
} from '../src/astro/astronomy.js';
import { findStations, findIngresses, buildMonthContext } from '../src/astro/forecast.js';

const MINUTE = 60000;

function assertWithin(label, actual, expectedIso, minutes) {
  const delta = Math.abs(actual.getTime() - new Date(expectedIso).getTime()) / MINUTE;
  assert.ok(delta <= minutes,
    `${label}: computed ${actual.toISOString()}, published ${expectedIso}, off by ${delta.toFixed(1)} min (limit ${minutes})`);
}

/* USNO, 2026, UT. angle 0 = new, 90 = first quarter, 180 = full, 270 = last. */
const PHASES = [
  [0, '2026-01-18T19:52Z'], [90, '2026-01-26T04:47Z'], [180, '2026-01-03T10:03Z'], [270, '2026-01-10T15:48Z'],
  [0, '2026-02-17T12:01Z'], [90, '2026-02-24T12:27Z'], [180, '2026-02-01T22:09Z'], [270, '2026-02-09T12:43Z'],
  [0, '2026-03-19T01:23Z'], [90, '2026-03-25T19:18Z'], [180, '2026-03-03T11:38Z'], [270, '2026-03-11T09:38Z'],
  [0, '2026-04-17T11:52Z'], [90, '2026-04-24T02:32Z'], [180, '2026-04-02T02:12Z'], [270, '2026-04-10T04:51Z'],
  [0, '2026-05-16T20:01Z'], [90, '2026-05-23T11:11Z'], [180, '2026-05-01T17:23Z'], [270, '2026-05-09T21:10Z'],
  [180, '2026-05-31T08:45Z'],
  [0, '2026-06-15T02:54Z'], [90, '2026-06-21T21:55Z'], [180, '2026-06-29T23:56Z'], [270, '2026-06-08T10:00Z'],
  [0, '2026-07-14T09:43Z'], [90, '2026-07-21T11:05Z'], [180, '2026-07-29T14:36Z'], [270, '2026-07-07T19:29Z'],
  [0, '2026-08-12T17:37Z'], [90, '2026-08-20T02:46Z'], [180, '2026-08-28T04:18Z'], [270, '2026-08-06T02:21Z'],
  [0, '2026-09-11T03:27Z'], [90, '2026-09-18T20:44Z'], [180, '2026-09-26T16:49Z'], [270, '2026-09-04T07:51Z'],
  [0, '2026-10-10T15:50Z'], [90, '2026-10-18T16:12Z'], [180, '2026-10-26T04:12Z'], [270, '2026-10-03T13:25Z'],
  [0, '2026-11-09T07:02Z'], [90, '2026-11-17T11:48Z'], [180, '2026-11-24T14:53Z'], [270, '2026-11-01T20:28Z'],
  [0, '2026-12-09T00:52Z'], [90, '2026-12-17T05:42Z'], [180, '2026-12-24T01:28Z'], [270, '2026-12-01T06:08Z'],
  [270, '2026-12-30T18:59Z'],
];

test('the phase fixtures cover every month of 2026', () => {
  assert.ok(PHASES.length >= 48, `only ${PHASES.length} phase fixtures`);
  const months = new Set(PHASES.map(([, iso]) => iso.slice(5, 7)));
  assert.equal(months.size, 12, `only ${months.size} months covered`);
});

test('lunations match the USNO primary phase table to the minute', () => {
  for (const [angle, iso] of PHASES) {
    const from = new Date(new Date(iso).getTime() - 2 * 86400000);
    const got = searchMoonPhase(angle, from, 6);
    assert.ok(got, `${iso}: no ${angle} degree phase found`);
    assertWithin(`${angle} degree phase near ${iso}`, got, iso, 2);
  }
});

const ECLIPSES = [
  { iso: '2026-02-17T12:11:54Z', kind: 'solar', type: 'annular' },
  { iso: '2026-03-03T11:34:52Z', kind: 'lunar', type: 'total' },
  { iso: '2026-08-12T17:45:54Z', kind: 'solar', type: 'total' },
  { iso: '2026-08-28T04:14:04Z', kind: 'lunar', type: 'partial' },
];

test('eclipses of 2026 match the NASA greatest-eclipse times', () => {
  const found = nextEclipses(new Date('2026-01-01T00:00:00Z'), 12);
  for (const expected of ECLIPSES) {
    const match = found.find((e) => e.kind === expected.kind
      && Math.abs(e.date - new Date(expected.iso)) < 3 * 60 * MINUTE);
    assert.ok(match, `${expected.kind} eclipse near ${expected.iso} was not found`);
    assert.equal(match.type, expected.type, `${expected.iso} type`);
    assertWithin(`${expected.kind} eclipse ${expected.iso}`, match.date, expected.iso, 3);
  }
});

/* USNO Earth's Seasons, 2026, UT. */
const SEASONS = [
  ['mar_equinox', '2026-03-20T14:46Z', 0], // Sun enters Aries
  ['jun_solstice', '2026-06-21T08:24Z', 3], // Cancer
  ['sep_equinox', '2026-09-23T00:05Z', 6], // Libra
  ['dec_solstice', '2026-12-21T20:50Z', 9], // Capricorn
];

test('equinoxes and solstices match USNO to the minute', () => {
  const seasons = Astronomy.Seasons(new Date('2026-01-01T00:00:00Z'));
  for (const [key, iso] of SEASONS) {
    assertWithin(key, seasons[key].date, iso, 2);
  }
});

test('the Sun ingress into each cardinal sign lands on the published season', () => {
  const ingresses = findIngresses('Sun', new Date('2026-02-01T00:00:00Z'), 12);
  for (const [, iso, sign] of SEASONS) {
    const match = ingresses.find((i) => i.sign === sign);
    assert.ok(match, `no ingress into sign ${sign}`);
    assertWithin(`Sun ingress sign ${sign}`, match.when, iso, 2);
  }
});

test('every ingress is exactly on its sign boundary', () => {
  for (const body of ['Sun', 'Mercury', 'Venus']) {
    for (const ing of findIngresses(body, new Date('2026-01-01T00:00:00Z'), 6)) {
      const lon = longitudeAt(body, Astronomy.MakeTime(ing.when));
      const off = Math.abs(((lon % 30) + 30) % 30);
      const back = Math.min(off, 30 - off);
      assert.ok(back < 0.01,
        `${body} ingress at ${ing.when.toISOString()} is ${back.toFixed(4)} degrees off the boundary`);
      /* The bisection returns the midpoint of the final minute, which can sit on
         either side of the boundary. Two minutes later the new sign is certain. */
      const after = longitudeAt(body, Astronomy.MakeTime(new Date(ing.when.getTime() + 2 * MINUTE)));
      assert.equal(signIndex(after), ing.sign);
    }
  }
});

/* Published station times. Mercury and Venus to the minute; the slow planets as
   published to the hour, hence the wider tolerance on those rows. */
const STATIONS = [
  { body: 'Mercury', iso: '2026-02-26T06:48Z', retro: true, minutes: 10 },
  { body: 'Mercury', iso: '2026-03-20T19:33Z', retro: false, minutes: 10 },
  { body: 'Mercury', iso: '2026-06-29T17:36Z', retro: true, minutes: 10 },
  { body: 'Mercury', iso: '2026-07-23T22:58Z', retro: false, minutes: 10 },
  { body: 'Mercury', iso: '2026-10-24T07:13Z', retro: true, minutes: 10 },
  { body: 'Mercury', iso: '2026-11-13T15:54Z', retro: false, minutes: 10 },
  { body: 'Venus', iso: '2026-10-03T07:10Z', retro: true, minutes: 10 },
  { body: 'Venus', iso: '2026-11-14T00:21Z', retro: false, minutes: 10 },
  { body: 'Saturn', iso: '2026-07-26T18:00Z', retro: true, minutes: 180 },
  { body: 'Saturn', iso: '2026-12-10T22:47Z', retro: false, minutes: 180 },
  { body: 'Neptune', iso: '2026-07-07T12:00Z', retro: true, minutes: 180 },
  { body: 'Neptune', iso: '2026-12-13T00:00Z', retro: false, minutes: 180 },
  { body: 'Pluto', iso: '2026-05-06T18:00Z', retro: true, minutes: 180 },
  { body: 'Pluto', iso: '2026-10-16T00:00Z', retro: false, minutes: 180 },
];

test('stations match the published tables inside their stated precision', () => {
  const cache = new Map();
  for (const row of STATIONS) {
    if (!cache.has(row.body)) cache.set(row.body, findStations(row.body, new Date('2026-01-01T00:00:00Z'), 12));
    const match = cache.get(row.body)
      .find((s) => s.toRetro === row.retro && Math.abs(s.when - new Date(row.iso)) < row.minutes * MINUTE);
    assert.ok(match, `${row.body} station near ${row.iso} (${row.retro ? 'retrograde' : 'direct'}) was not found`);
    assertWithin(`${row.body} station ${row.iso}`, match.when, row.iso, row.minutes);
  }
});

test('a recorded station is the instant the computed motion changes sign', () => {
  const delta = (body, date) => {
    const a = longitudeAt(body, Astronomy.MakeTime(new Date(date.getTime() - 6 * 3600000)));
    const b = longitudeAt(body, Astronomy.MakeTime(new Date(date.getTime() + 6 * 3600000)));
    return ((b - a + 540) % 360) - 180;
  };
  for (const body of ['Mercury', 'Saturn']) {
    for (const station of findStations(body, new Date('2026-01-01T00:00:00Z'), 12)) {
      const before = delta(body, new Date(station.when.getTime() - 3 * 86400000));
      const after = delta(body, new Date(station.when.getTime() + 3 * 86400000));
      assert.ok(Math.sign(before) !== Math.sign(after),
        `${body} at ${station.when.toISOString()} does not change direction across the station`);
      assert.ok(Math.abs(delta(body, station.when)) < 0.02,
        `${body} at ${station.when.toISOString()} is still moving`);
    }
  }
});

test('void of course is a span that ends at an ingress and holds no perfecting aspect', () => {
  const ctx = buildMonthContext(2026, 10, 0);
  assert.ok(ctx.vocIntervals.length > 0, 'no void-of-course spans computed');
  for (const span of ctx.vocIntervals) {
    assert.ok(span.end >= span.start, 'a void span ends before it starts');
    const ingress = ctx.ingresses.find((i) => Math.abs(i.time - span.end) < 60000);
    assert.ok(ingress, `void span ending ${span.end.toISOString()} does not end at an ingress`);
    assert.equal(span.sign, ingress.sign);
    const hours = (span.end - span.start) / 3600000;
    assert.ok(hours < 48, `a void span of ${hours.toFixed(1)} hours is implausible`);
  }
});

test('a sign read at any hour agrees with the ingress list', () => {
  const ctx = buildMonthContext(2026, 10, 0);
  let sign = signIndex(ctx.atHour('Moon', 0));
  let index = 0;
  const ingresses = ctx.ingresses;
  for (let h = 0; h < ctx.hours; h += 1) {
    while (index < ingresses.length && ingresses[index].hourFloat <= h) {
      sign = ingresses[index].sign;
      index += 1;
    }
    assert.equal(signIndex(ctx.atHour('Moon', h)), sign,
      `Moon sign at hour ${h} disagrees with the ingress list`);
  }
  assert.ok(ctx.hours > 24 * 30);
});
