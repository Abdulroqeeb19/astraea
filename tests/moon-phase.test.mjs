/**
 * Phase naming contract.
 *
 * The name is a function of the elongation alone, with +/- 6 degree windows
 * around the four exact points. These tests pin the boundaries, the reference
 * instant from the brief, and the rule that a name can never contradict the
 * illumination that is printed beside it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phaseIndexFor, phaseFor, moonState, PHASE_NAMES } from '../src/astro/lunar.js';
import { moonPhase } from '../src/astro/astronomy.js';
import { phaseName as seoPhaseName } from '../worker/seo/sky.js';

test('30 November 2026, 12:00 UTC is a waning gibbous at 58%', () => {
  const at = new Date('2026-11-30T12:00:00Z');
  const state = moonState(at);
  assert.ok(Math.abs(state.elongation - 260.44) < 0.2,
    `elongation is ${state.elongation.toFixed(2)} degrees`);
  assert.ok(Math.abs(state.illumination - 0.58) < 0.01,
    `illumination is ${(state.illumination * 100).toFixed(1)}%`);
  assert.equal(state.phase.name, 'Waning gibbous');
});

test('the windows around the exact points are six degrees wide', () => {
  const cases = [
    [0, 'New Moon'], [6, 'New Moon'], [6.01, 'Waxing crescent'], [354, 'New Moon'], [353.9, 'Waning crescent'],
    [84, 'First quarter'], [83.9, 'Waxing crescent'], [96, 'First quarter'], [96.1, 'Waxing gibbous'],
    [174, 'Full Moon'], [173.9, 'Waxing gibbous'], [186, 'Full Moon'], [186.1, 'Waning gibbous'],
    [264, 'Last quarter'], [263.9, 'Waning gibbous'], [276, 'Last quarter'], [276.1, 'Waning crescent'],
    [45, 'Waxing crescent'], [135, 'Waxing gibbous'], [225, 'Waning gibbous'], [315, 'Waning crescent'],
  ];
  for (const [angle, expected] of cases) {
    assert.equal(phaseFor(angle).name, expected, `${angle} degrees should be ${expected}`);
  }
});

test('every one of the eight phases is reachable', () => {
  const names = new Set();
  for (let a = 0; a < 360; a += 0.5) names.add(phaseIndexFor(a));
  assert.equal(names.size, 8, 'all eight buckets are produced');
  assert.equal(PHASE_NAMES.length, 8);
});

test('a phase name never contradicts its illumination', () => {
  const start = Date.UTC(1900, 0, 1);
  const step = (Date.UTC(2100, 0, 1) - start) / 240;
  for (let i = 0; i < 240; i++) {
    const at = new Date(start + i * step);
    const { phase, illumination } = moonState(at);
    const lit = illumination * 100;
    const name = phase.name;
    if (name.includes('gibbous')) {
      assert.ok(lit > 50, `${name} at ${at.toISOString()} is only ${lit.toFixed(1)}% lit`);
    }
    if (name.includes('crescent')) {
      assert.ok(lit < 50, `${name} at ${at.toISOString()} is ${lit.toFixed(1)}% lit`);
    }
    if (name === 'Full Moon') {
      assert.ok(lit > 94, `Full Moon at ${at.toISOString()} is only ${lit.toFixed(1)}% lit`);
    }
    if (name === 'New Moon') {
      assert.ok(lit < 6, `New Moon at ${at.toISOString()} is ${lit.toFixed(1)}% lit`);
    }
    if (name.includes('quarter')) {
      assert.ok(lit > 42 && lit < 58, `${name} at ${at.toISOString()} is ${lit.toFixed(1)}% lit`);
    }
  }
});

test('the SEO pages ask the same module for the phase name', () => {
  for (let a = 0; a < 360; a += 7.3) {
    assert.equal(seoPhaseName(a), phaseFor(a).name, `SEO name disagrees at ${a} degrees`);
  }
  const at = new Date('2026-11-30T12:00:00Z');
  assert.equal(seoPhaseName(moonPhase(at).angle), 'Waning gibbous');
});

test('the next exact phase and next ingress are after the instant asked for', () => {
  const at = new Date('2026-11-30T12:00:00Z');
  const state = moonState(at);
  assert.ok(state.nextQuarter && state.nextQuarter.at > at, 'a next exact phase is returned');
  assert.ok(state.nextIngress && state.nextIngress.time > at, 'a next ingress is returned');
  assert.equal(state.nextQuarter.name, 'Last quarter');
});
