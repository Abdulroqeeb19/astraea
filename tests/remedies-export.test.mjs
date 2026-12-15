import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_REMEDIES, formatRemedyExport } from '../src/lib/remedies.js';

test('formatRemedyExport includes title, steps and sources', () => {
  const r = ALL_REMEDIES[0];
  const out = formatRemedyExport(r);
  assert.match(out, new RegExp(r.title));
  assert.match(out, /## Steps/);
  assert.match(out, /## Sources/);
  assert.match(out, /Cosmoryth/);
});

test('formatRemedyExport privacy toggle excludes chart details by default', () => {
  const r = ALL_REMEDIES[0];
  const out = formatRemedyExport(r, { includeChartDetails: false, chartDetails: 'SECRET' });
  assert.ok(!out.includes('SECRET'));
  assert.ok(!out.includes('## Chart details'));
});

test('formatRemedyExport privacy toggle includes chart details when on', () => {
  const r = ALL_REMEDIES[0];
  const out = formatRemedyExport(r, { includeChartDetails: true, chartDetails: 'SECRET' });
  assert.ok(out.includes('SECRET'));
  assert.match(out, /## Chart details/);
});
