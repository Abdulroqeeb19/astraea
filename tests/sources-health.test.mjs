import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyOutcome } from '../scripts/sources-health.mjs';

test('classifyOutcome ok', () => {
  assert.equal(classifyOutcome({ status: 200, finalUrl: 'https://a.com', originalUrl: 'https://a.com', error: null }), 'ok');
});

test('classifyOutcome redirected when final differs', () => {
  assert.equal(classifyOutcome({ status: 200, finalUrl: 'https://b.com', originalUrl: 'https://a.com', error: null }), 'redirected');
});

test('classifyOutcome broken on 404', () => {
  assert.equal(classifyOutcome({ status: 404, finalUrl: 'https://a.com', originalUrl: 'https://a.com', error: null }), 'broken');
});

test('classifyOutcome unverifiable on 403', () => {
  assert.equal(classifyOutcome({ status: 403, finalUrl: 'https://a.com', originalUrl: 'https://a.com', error: null }), 'unverifiable');
});

test('classifyOutcome broken on error', () => {
  assert.equal(classifyOutcome({ status: 0, finalUrl: 'https://a.com', originalUrl: 'https://a.com', error: 'timeout' }), 'broken');
});
