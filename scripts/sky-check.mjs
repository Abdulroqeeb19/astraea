#!/usr/bin/env node
/**
 * Nightly deployment-drift check: compares a deployed /api/sky/today with the
 * same local module at the same instant, and fails on any disagreement outside a
 * one-arcsecond rounding margin.
 *
 *   node scripts/sky-check.mjs                       # production
 *   node scripts/sky-check.mjs --url http://localhost:3000
 *
 * What this proves: the deployment is serving the current computation. It catches
 * a stale build, a payload cached for the wrong UTC day, or a rewritten response.
 *
 * What it cannot prove: that the sky values are right. Both sides are the same
 * implementation, so a systematic error would agree with itself. Correctness
 * against an independent ephemeris is scripts/sky-reference-check.mjs, which the
 * nightly workflow runs as a separate step.
 */
import { positionsAt, moonPhase } from '../src/astro/astronomy.js';
import { phaseFor } from '../src/astro/lunar.js';
import { signIndex } from '../src/astro/astronomy.js';
import { SIGNS } from '../src/data/content.js';

const args = process.argv.slice(2);
const urlIndex = args.indexOf('--url');
const base = urlIndex >= 0 ? args[urlIndex + 1] : 'https://astraea-project-hrsbi6.freebuff.site';
const endpoint = `${base.replace(/\/$/, '')}/api/sky/today`;

const res = await fetch(endpoint, { headers: { accept: 'application/json' } });
if (!res.ok) {
  console.error(`sky-check: ${endpoint} answered ${res.status}`);
  process.exit(1);
}
const remote = await res.json();
const at = new Date(remote.computedFor);
if (Number.isNaN(at.getTime())) {
  console.error('sky-check: response has no usable computedFor');
  process.exit(1);
}

const norm = (d) => ((d % 360) + 360) % 360;
const arcsec = (a, b) => ((norm(a - b) + 180) % 360 - 180) * 3600;
const problems = [];

if (remote.date !== at.toISOString().slice(0, 10)) {
  problems.push(`date ${remote.date} does not match computedFor ${at.toISOString()}`);
}
const today = new Date().toISOString().slice(0, 10);
if (remote.date !== today) {
  problems.push(`the deployment is serving ${remote.date}, but today is ${today}: the snapshot is a day behind`);
}

const local = positionsAt(at);
for (const row of remote.bodies || []) {
  const got = local[row.body];
  if (!got) { problems.push(`${row.body} is not computed locally`); continue; }
  const delta = Math.abs(arcsec(row.longitude, got.lon));
  if (delta > 1) problems.push(`${row.body} differs by ${delta.toFixed(2)}"`);
  if (row.retrograde !== got.retro) problems.push(`${row.body} retrograde flag differs`);
}

const mp = moonPhase(at);
const phase = phaseFor(mp.angle);
if (remote.moon?.phase !== phase.name) {
  problems.push(`phase ${remote.moon?.phase} should be ${phase.name}`);
}
if (Math.abs((remote.moon?.illumination ?? 0) - mp.illumination) > 0.001) {
  problems.push(`illumination ${remote.moon?.illumination} should be ${mp.illumination.toFixed(4)}`);
}
if (remote.moon?.sign !== SIGNS[signIndex(local.Moon.lon)].name) {
  problems.push(`Moon sign ${remote.moon?.sign} should be ${SIGNS[signIndex(local.Moon.lon)].name}`);
}

if (problems.length) {
  console.error(`sky-check (deployment drift) FAILED for ${remote.date} (${endpoint})`);
  for (const p of problems) console.error(` - ${p}`);
  process.exit(1);
}
console.log(`sky-check OK for ${remote.date}: deployed payload matches the local module at ${at.toISOString()} (${(remote.bodies || []).length} bodies, ${remote.moon?.phase}, ${(remote.moon?.illumination * 100).toFixed(1)}% lit). This proves deployment drift only; correctness is the reference check.`);
