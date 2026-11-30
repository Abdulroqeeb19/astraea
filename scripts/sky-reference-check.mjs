#!/usr/bin/env node
/**
 * Nightly sky correctness check.
 *
 *   node scripts/sky-reference-check.mjs                     # production
 *   node scripts/sky-reference-check.mjs --url http://localhost:3000
 *
 * This is the second of the two nightly checks, and they prove different things:
 *
 *   scripts/sky-check.mjs        deployed JSON versus the local module.
 *                                Proves the deployment serves the current code:
 *                                no stale build, no cached previous day, no
 *                                rounded or rewritten payload. It cannot prove
 *                                the sky itself is right, because both sides are
 *                                the same implementation.
 *
 *   this script                  deployed JSON and the local module versus a
 *                                fresh Swiss Ephemeris computation for the same
 *                                instant. Proves the numbers are right against an
 *                                independent ephemeris, not merely self-consistent.
 *                                It also re-derives the phase name and
 *                                illumination from the Swiss Sun and Moon, and
 *                                re-checks three committed reference instants so
 *                                the dated baseline cannot quietly rot.
 *
 * Reference: the Swiss Ephemeris through swisseph-wasm (Moshier fallback, because
 * no .se1 files ship with the package), the same reference the accuracy suite
 * uses. Tolerances are the published per-body tolerances in src/data/accuracy.js,
 * plus one arcsecond for the four-decimal rounding in the public JSON.
 *
 * Exit status 1 is the alarm. It needs no credentials and writes nothing.
 */
import { readFile } from 'node:fs/promises';
import SwissEph from 'swisseph-wasm';
import { positionsAt } from '../src/astro/astronomy.js';
import { phaseFor } from '../src/astro/lunar.js';
import { SIGNS } from '../src/data/content.js';
import { ACCURACY } from '../src/data/accuracy.js';

const args = process.argv.slice(2);
const urlIndex = args.indexOf('--url');
const base = urlIndex >= 0 ? args[urlIndex + 1] : 'https://astraea-project-hrsbi6.freebuff.site';
const endpoint = `${base.replace(/\/$/, '')}/api/sky/today`;

const BODIES = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
const TOLERANCE = Object.fromEntries(ACCURACY.bodies.map((b) => [b.body, b.toleranceArcsec]));
const API_ROUNDING = 1; // four decimal places is 0.36 arcseconds

const norm360 = (d) => ((d % 360) + 360) % 360;
const arcsec = (a, b) => ((norm360(a - b) + 180) % 360 - 180) * 3600;
const fmt = (n) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}"`;
const signOf = (lon) => SIGNS[Math.floor(norm360(lon) / 30)].name;
const round = (deg) => Math.round(deg * 1e6) / 1e6;

function julianDayUTC(date) {
  const hours = date.getUTCHours() + date.getUTCMinutes() / 60
    + date.getUTCSeconds() / 3600 + date.getUTCMilliseconds() / 3600000;
  return solarSwe.julday(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), hours);
}

const problems = [];
const fail = (message) => problems.push(message);

/* ------------------------------------------------------------------ */
/* the deployed payload                                               */
/* ------------------------------------------------------------------ */
let remote;
try {
  const res = await fetch(endpoint, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`answered ${res.status}`);
  remote = await res.json();
} catch (error) {
  console.error(`sky-reference-check: ${endpoint} could not be read (${error.message})`);
  process.exit(1);
}

const at = new Date(remote.computedFor);
if (Number.isNaN(at.getTime())) {
  console.error('sky-reference-check: response has no usable computedFor');
  process.exit(1);
}
if (remote.date !== at.toISOString().slice(0, 10)) {
  fail(`date ${remote.date} does not match computedFor ${at.toISOString()}`);
}
const today = new Date().toISOString().slice(0, 10);
if (remote.date !== today) {
  fail(`the deployment is serving ${remote.date}, but today is ${today}: the snapshot is a day behind`);
}
if (!Array.isArray(remote.bodies) || remote.bodies.length !== BODIES.length) {
  fail(`payload carries ${remote.bodies?.length ?? 0} bodies, expected ${BODIES.length}`);
}

/* ------------------------------------------------------------------ */
/* the independent reference                                          */
/* ------------------------------------------------------------------ */
const solarSwe = new SwissEph();
await solarSwe.initSwissEph();
console.log('sky-reference-check: Swiss Ephemeris initialised');

function swissAt(date, bodies) {
  const jd = julianDayUTC(date);
  const flags = solarSwe.SEFLG_SWIEPH | solarSwe.SEFLG_SPEED;
  const out = {};
  for (const { name, constant } of bodies) {
    const [lon, , , speed] = solarSwe.calc_ut(jd, solarSwe[constant], flags);
    out[name] = { lon: round(norm360(lon)), speed };
  }
  return out;
}

const API_BODIES = BODIES.map((name) => ({ name, constant: `SE_${name.toUpperCase()}` }));
const swiss = swissAt(at, API_BODIES);
const local = positionsAt(at);

console.log(`sky-reference-check for ${remote.date} (${at.toISOString()})`);
console.log(`reference: ${ACCURACY.reference}`);

/* ------------------------------------------------------------------ */
/* 1. deployed payload versus the Swiss Ephemeris                     */
/* ------------------------------------------------------------------ */
for (const body of BODIES) {
  const row = remote.bodies?.find((b) => b.body === body);
  if (!row) { fail(`payload is missing ${body}`); continue; }
  const reference = swiss[body].lon;
  const deltaRemote = arcsec(row.longitude, reference);
  const deltaLocal = arcsec(local[body].lon, reference);
  const limit = (TOLERANCE[body] ?? 60) + API_ROUNDING;

  if (Math.abs(deltaRemote) > limit) {
    fail(`${body}: deployed ${row.longitude.toFixed(4)} is ${fmt(deltaRemote)} from the Swiss Ephemeris (limit ${limit}")`);
  }
  if (Math.abs(deltaLocal) > limit) {
    fail(`${body}: local module ${local[body].lon.toFixed(4)} is ${fmt(deltaLocal)} from the Swiss Ephemeris (limit ${limit}")`);
  }
  if (row.retrograde !== local[body].retro) {
    fail(`${body}: deployed retrograde ${row.retrograde} disagrees with the local module ${local[body].retro}`);
  }
  if (body !== 'Sun' && body !== 'Moon' && row.retrograde !== (swiss[body].speed < 0)) {
    fail(`${body}: deployed retrograde ${row.retrograde} disagrees with the Swiss Ephemeris`);
  }

  /* A sign or phase disagreement exactly on a boundary is expected rounding, not
     a wrong sky; report it and keep going. */
  const boundary = Math.abs(norm360(reference) % 30) < 0.02 || Math.abs((norm360(reference) % 30) - 30) < 0.02;
  const expectedSign = signOf(reference);
  if (row.sign !== expectedSign && !boundary) {
    fail(`${body}: deployed sign ${row.sign} is not the reference sign ${expectedSign}`);
  }

  console.log(`  ${body.padEnd(8)} deployed ${fmt(deltaRemote).padStart(8)}  local ${fmt(deltaLocal).padStart(8)}  limit ${limit}"`);
}

/* ------------------------------------------------------------------ */
/* 2. lunar state derived from the Swiss Sun and Moon                 */
/* ------------------------------------------------------------------ */
const swissElongation = norm360(swiss.Moon.lon - swiss.Sun.lon);
const swissPhase = phaseFor(swissElongation);
const swissIllumination = (1 - Math.cos((swissElongation * Math.PI) / 180)) / 2;

if (typeof remote.moon?.phase !== 'string') {
  fail('payload has no Moon phase');
} else if (Math.abs(Number(remote.moon.angle) - swissElongation) > 0.05) {
  fail(`Moon angle ${remote.moon.angle} does not match the reference elongation ${swissElongation.toFixed(4)}`);
} else if (remote.moon.phase !== swissPhase.name) {
  /* Names are decided in six degree windows, so a disagreement only counts when
     the reference elongation is not sitting on a window edge. */
  const edges = [0, 6, 84, 90, 96, 174, 180, 186, 264, 270, 276, 354];
  const onEdge = edges.some((e) => Math.abs(((swissElongation - e + 540) % 360) - 180) < 0.1);
  if (!onEdge) {
    fail(`Moon phase ${remote.moon.phase} is not the reference ${swissPhase.name} at ${swissElongation.toFixed(2)} degrees`);
  } else {
    console.log(`  phase is at a window edge (${swissElongation.toFixed(2)} degrees): names may differ by rounding`);
  }
}
if (Math.abs((Number(remote.moon?.illumination) || 0) - swissIllumination) > 0.01) {
  fail(`Moon illumination ${remote.moon?.illumination} is not the reference ${swissIllumination.toFixed(4)}`);
}
if (remote.moon?.sign !== signOf(swiss.Moon.lon)) {
  const edge = Math.abs(norm360(swiss.Moon.lon) % 30) < 0.02;
  if (!edge) fail(`Moon sign ${remote.moon?.sign} is not the reference ${signOf(swiss.Moon.lon)}`);
}
console.log(`  Moon     ${remote.moon?.phase}, ${(swissIllumination * 100).toFixed(1)}% lit, ${signOf(swiss.Moon.lon)} per reference`);

/* ------------------------------------------------------------------ */
/* 3. the committed reference fixture, re-derived                     */
/* ------------------------------------------------------------------ */
const fixture = JSON.parse(await readFile(new URL('../tests/fixtures/ephemeris-dense.json', import.meta.url), 'utf8'));
if (!/Swiss Ephemeris/i.test(fixture.source || '')) {
  fail('the committed reference fixture does not name its Swiss Ephemeris source');
}
const FIXTURE_CONSTANTS = {
  Sun: 'SE_SUN', Moon: 'SE_MOON', Mercury: 'SE_MERCURY', Venus: 'SE_VENUS', Mars: 'SE_MARS',
  Jupiter: 'SE_JUPITER', Saturn: 'SE_SATURN', Uranus: 'SE_URANUS', Neptune: 'SE_NEPTUNE',
  Pluto: 'SE_PLUTO', Chiron: 'SE_CHIRON', NorthNode: 'SE_MEAN_NODE', Lilith: 'SE_MEAN_APOG',
};
for (const index of [0, Math.floor(fixture.instants.length / 2), fixture.instants.length - 1]) {
  const inst = fixture.instants[index];
  const rows = Object.keys(inst.bodies).map((name) => ({ name, constant: FIXTURE_CONSTANTS[name] }));
  const fresh = swissAt(new Date(inst.utc), rows);
  for (const { name } of rows) {
    const delta = Math.abs(arcsec(inst.bodies[name].lon, fresh[name].lon));
    if (delta > 0.01) {
      fail(`reference fixture ${inst.utc} ${name} is ${delta.toFixed(3)}" from a fresh Swiss Ephemeris value; the dated baseline was altered`);
    }
  }
}

solarSwe.close();

if (problems.length) {
  console.error(`sky-reference-check FAILED for ${remote.date}:`);
  for (const problem of problems) console.error(` - ${problem}`);
  process.exit(1);
}
console.log(`sky-reference-check OK for ${remote.date}: 10 bodies, phase and illumination agree with the Swiss Ephemeris; reference fixture re-derived.`);
