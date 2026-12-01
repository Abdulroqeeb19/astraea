#!/usr/bin/env node
/**
 * Regenerates src/data/accuracy.js: the accuracy table the methodology page
 * renders. Every number here is measured by running the app's ephemeris against
 * the Swiss Ephemeris fixture, so nothing on the page is hand-typed.
 *
 *   node scripts/accuracy-report.mjs
 *
 * The output is committed with its date and the code revision it ran against,
 * and tests/ephemeris-dense.test.mjs fails if the stored maxima drift from a
 * fresh measurement.
 *
 * The measurement is compared with the committed table before anything is
 * written. When the numbers are the same, the file is left untouched: rewriting
 * it with today's date and the current HEAD would dirty the tree on every build
 * and let the published provenance name a revision that never held those
 * numbers. The file changes only when the measurement does, so the date and the
 * revision it records stay the ones that produced it.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { positionsAt, houseCusps, meanNode } from '../src/astro/astronomy.js';

const ROOT = new URL('../', import.meta.url);
const fixture = JSON.parse(await readFile(new URL('tests/fixtures/ephemeris-dense.json', ROOT), 'utf8'));
const pkg = JSON.parse(await readFile(new URL('node_modules/astronomy-engine/package.json', ROOT), 'utf8'));

/** Per-body tolerances, in arcseconds. Chiron and the Moon get their own. */
export const TOLERANCE = {
  Sun: 15, Moon: 90, Mercury: 30, Venus: 30, Mars: 30, Jupiter: 30,
  Saturn: 30, Uranus: 30, Neptune: 45, Pluto: 30,
  Chiron: 26000, NorthNode: 60, Lilith: 1200,
};

const norm = (d) => ((d % 360) + 360) % 360;
const arcsec = (a, b) => ((norm(a - b) + 180) % 360 - 180) * 3600;
const round1 = (n) => Math.round(n * 10) / 10;

const stats = {};
for (const body of fixture.bodies) {
  stats[body] = { body, maxArcsec: 0, meanArcsec: 0, samples: 0, toleranceArcsec: TOLERANCE[body] };
}

for (const inst of fixture.instants) {
  const at = new Date(inst.utc);
  const pos = positionsAt(at);
  const node = meanNode(at).north;
  for (const [body, ref] of Object.entries(inst.bodies)) {
    const got = body === 'NorthNode' ? node : pos[body]?.lon;
    if (got == null) throw new Error(`no computed longitude for ${body}`);
    const delta = Math.abs(arcsec(got, ref.lon));
    const s = stats[body];
    s.maxArcsec = Math.max(s.maxArcsec, delta);
    s.meanArcsec += delta;
    s.samples += 1;
  }
}

const bodies = Object.values(stats).map((s) => ({
  ...s,
  maxArcsec: round1(s.maxArcsec),
  meanArcsec: round1(s.meanArcsec / s.samples),
}));

/* Chiron's two-body propagation is measured from a 2026 osculating epoch, so
   its error near that epoch is worth publishing beside the 1900-2100 maximum. */
let chironNear = 0;
let chironNearCount = 0;
for (const inst of fixture.instants) {
  const year = Number(inst.utc.slice(0, 4));
  if (Math.abs(year - 2026) > 10) continue;
  const at = new Date(inst.utc);
  const delta = Math.abs(arcsec(positionsAt(at).Chiron.lon, inst.bodies.Chiron.lon));
  chironNear = Math.max(chironNear, delta);
  chironNearCount += 1;
}

let angleMax = 0;
let compared = 0;
let skipped = 0;
for (const chart of fixture.charts) {
  const h = houseCusps(new Date(chart.utc), chart.lat, chart.lon);
  if (h.system !== chart.houseSystem) { skipped += 1; continue; }
  compared += 1;
  angleMax = Math.max(angleMax, Math.abs(arcsec(h.asc, chart.asc)), Math.abs(arcsec(h.mc, chart.mc)));
  for (let i = 1; i <= 12; i++) angleMax = Math.max(angleMax, Math.abs(arcsec(h.cusps[i], chart.cusps[i - 1])));
}

const git = (args) => execFileSync('git', args, { cwd: new URL('.', ROOT), encoding: 'utf8' }).trim();

let commit = 'unknown';
let dirty = false;
try {
  commit = git(['rev-parse', '--short', 'HEAD']) || commit;
  /* The report names the code revision the numbers came from. If the code that
     computes them differs from that revision, say so rather than implying the
     numbers are already committed there. */
  dirty = git(['status', '--porcelain', '--', 'src/astro', 'tests/fixtures', 'src/lib', 'scripts/accuracy-report.mjs'])
    .length > 0;
} catch { /* not a git checkout */ }

const report = {
  generated: new Date().toISOString().slice(0, 10),
  commit,
  dirty,
  library: { name: 'astronomy-engine', version: pkg.version },
  reference: fixture.source,
  instants: fixture.instants.length,
  charts: fixture.charts.length,
  anglesCompared: compared,
  anglesSkippedPolarFallback: skipped,
  bodies,
  chironNearEpoch: { maxArcsec: round1(chironNear), years: '2016-2036', samples: chironNearCount },
  angles: { maxArcsec: round1(angleMax), toleranceArcsec: 120, compared },
};

/* The fields that make up the measurement. `generated`, `commit` and `dirty`
   describe the run, not the numbers, so they are compared separately. */
const measured = (r) => ({
  library: r.library,
  reference: r.reference,
  instants: r.instants,
  charts: r.charts,
  anglesCompared: r.anglesCompared,
  anglesSkippedPolarFallback: r.anglesSkippedPolarFallback,
  bodies: r.bodies,
  chironNearEpoch: r.chironNearEpoch,
  angles: r.angles,
});

let previous = null;
try {
  previous = (await import(new URL('src/data/accuracy.js', ROOT))).ACCURACY ?? null;
} catch { /* first run, or the committed table cannot be read */ }

if (previous && JSON.stringify(measured(previous)) === JSON.stringify(measured(report))) {
  console.log(`src/data/accuracy.js already records this measurement (${previous.generated}, ${previous.commit}); left untouched, so the published provenance stays the run that produced it.`);
  process.exit(0);
}

const file = `/* Generated by scripts/accuracy-report.mjs. Do not edit by hand.
   Measured ${report.generated} with ${report.library.name} ${report.library.version} against ${report.reference}, using the code at commit ${report.commit}${dirty ? ' with uncommitted changes' : ''}. */
export const ACCURACY = ${JSON.stringify(report, null, 2)};

export default ACCURACY;
`;

await writeFile(new URL('src/data/accuracy.js', ROOT), file);
console.log(`Wrote src/data/accuracy.js: ${bodies.length} bodies, ${compared} charts compared, worst angle ${report.angles.maxArcsec}"${dirty ? ' (working tree has uncommitted changes; commit the table with the code that changed it)' : ''}`);
for (const b of bodies) {
  console.log(`${b.body.padEnd(10)} max ${String(b.maxArcsec).padStart(9)}"  mean ${String(b.meanArcsec).padStart(7)}"  tolerance ${b.toleranceArcsec}"`);
}
