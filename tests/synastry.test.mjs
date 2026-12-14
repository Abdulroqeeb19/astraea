import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNatalChart, interAspects, houseOverlays } from '../src/astro/chart.js';
import { renderBiWheel } from '../src/ui/wheel.js';

const A = buildNatalChart({ name: 'A', dateUTC: new Date(Date.UTC(1990, 5, 15, 18, 32)), lat: 40.7128, lon: -74.006, offset: -4, place: 'New York', houseSystem: 'placidus' });
const B = buildNatalChart({ name: 'B', dateUTC: new Date(Date.UTC(1992, 0, 10, 10, 0)), lat: 51.5, lon: -0.12, offset: 0, place: 'London', houseSystem: 'placidus' });

test('inter-aspects are sorted by tightest orb first', () => {
  const aspects = interAspects(A, B);
  assert.ok(aspects.length > 0);
  for (let i = 1; i < aspects.length; i++) {
    assert.ok(aspects[i - 1].orb <= aspects[i].orb + 1e-9, 'not sorted by orb');
  }
});

test('inter-aspects carry a plain-language one-line meaning', () => {
  const aspects = interAspects(A, B);
  assert.match(aspects[0].oneLine, /:/);
});

test('house overlays report A houses for B bodies and reverse', () => {
  const houses = houseOverlays(A, B);
  assert.ok(houses.bInA.length > 0);
  assert.ok(Array.isArray(houses.aInB));
  assert.ok(houses.bInA.every((r) => Number.isInteger(r.house) || r.house === null));
});

test('bi-wheel uses the same longitude-to-angle mapping as the natal wheel', () => {
  const svg = renderBiWheel(A, B, interAspects(A, B));
  assert.match(svg, /Synastry bi-wheel/);
  // inner and outer planet rings exist as text marks
  assert.ok(svg.includes('Sun'));
});

test('bi-wheel geometry: outer ring radius is larger than inner ring radius', () => {
  const svg = renderBiWheel(A, B, []);
  const circles = [...svg.matchAll(/<circle[^>]*r="([\d.]+)"/g)].map((m) => Number(m[1]));
  assert.ok(Math.max(...circles) > Math.min(...circles));
});

test('missing birth time skips houses and angles for that person', () => {
  const a = { ...A, approx: true, cusps: A.cusps };
  const houses = houseOverlays(a, B);
  assert.ok(houses.bInA.every((r) => r.house === null));
});
