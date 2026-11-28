/**
 * Perf budgets.
 *
 * Two things made ASTRAEA's boot slow, and both regress silently: the month
 * context was sampled for every body every hour, and the boot cast does far
 * more ephemeris work than one chart. These are ceilings, not benchmarks -
 * generous enough for a shared CI runner, tight enough that undoing either
 * optimisation fails the build.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNatalChart } from '../src/astro/chart.js';
import { buildMonth, buildMonthContext, currentSky } from '../src/astro/forecast.js';
import { numerology } from '../src/astro/numerology.js';
import { bootApp, errors } from './helpers/app.mjs';

/* A 31-day month sampled this way costs 2,388 samples. Sampling every body
   hourly would cost 9,516, which is what this ceiling exists to stop. */
const SAMPLE_CEILING = 3200;

/* Cold local measurement for the chart + sky + month pipeline is ~140 ms.
   The app's jsdom boot (fresh DOM, module graph, cast and first paint) is
   ~1 s locally. Both ceilings leave several times that headroom. */
const BOOT_PIPELINE_CEILING_MS = 1500;
const APP_BOOT_CEILING_MS = 8000;

const BIRTH = {
  name: 'Alex Rivera',
  dateUTC: new Date(Date.UTC(1990, 5, 15, 18, 32)),
  lat: 40.7128,
  lon: -74.006,
  offset: -4,
  place: 'New York, NY',
  houseSystem: 'placidus',
};

test('the app boots inside its time budget', async () => {
  const started = performance.now();
  await bootApp({ profile: {
    name: BIRTH.name, date: '1990-06-15', time: '14:32', offset: -4,
    lat: 40.7128, lon: -74.006, place: BIRTH.place, timezone: 'America/New_York',
    houseSystem: 'placidus', timeUnknown: false, sample: true,
  } });
  const elapsed = performance.now() - started;

  assert.ok(document.querySelector('.db-hero'), 'the dashboard is on screen');
  assert.ok(elapsed < APP_BOOT_CEILING_MS,
    `jsdom boot took ${elapsed.toFixed(0)}ms, budget ${APP_BOOT_CEILING_MS}ms`);
});

test('the month context stays inside its sample budget', () => {
  const ctx = buildMonthContext(2026, 0, -5);
  const total = Object.values(ctx.lon).reduce((sum, arr) => sum + arr.length, 0);

  assert.ok(total <= SAMPLE_CEILING,
    `month context sampled ${total} positions, budget ${SAMPLE_CEILING}`);
  /* The Moon keeps its hourly samples: every ingress and void-of-course
     boundary is found from them, so coarsening it would trade precision for
     the budget rather than spend the budget well. */
  assert.equal(ctx.lon.Moon.length, ctx.hours, 'the Moon is still sampled hourly');
  assert.ok(ctx.lon.Uranus.length < ctx.hours / 4, 'slow bodies are sampled coarsely');
});

test('a cold boot of the chart, sky and month stays inside its time budget', () => {
  const num = numerology({
    name: BIRTH.name, dateUTC: BIRTH.dateUTC, offset: BIRTH.offset, currentDate: new Date(),
  });

  const started = performance.now();
  const natal = buildNatalChart(BIRTH);
  currentSky(natal, new Date(), BIRTH.offset, num);
  const month = buildMonth(natal, 2026, 2, BIRTH.offset, num);
  const elapsed = performance.now() - started;

  assert.equal(month.days.length, 31);
  assert.ok(elapsed < BOOT_PIPELINE_CEILING_MS,
    `chart + sky + month took ${elapsed.toFixed(0)}ms, budget ${BOOT_PIPELINE_CEILING_MS}ms`);
});

test('no unhandled rejections were raised during the boot', () => {
  assert.deepEqual(errors, []);
});
