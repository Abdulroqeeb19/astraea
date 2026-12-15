import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, click, waitFor } from './helpers/app.mjs';

const PROFILE = {
  name: 'Alex Rivera', date: '1990-06-15', time: '14:32', offset: -4,
  lat: 40.7128, lon: -74.006, place: 'New York, NY', timezone: 'America/New_York',
  houseSystem: 'placidus', timeUnknown: false, sample: true,
};

test('collapsed remedy card has no per-step source text or export controls', async () => {
  await bootApp({ profile: PROFILE });
  click('[data-view="remedies"]');
  await waitFor(() => document.querySelector('.remedy-card'), { timeout: 30000, label: 'remedies' });
  const card = document.querySelector('.remedy-card');
  assert.ok(card);
  assert.ok(!card.textContent.includes('No source linked yet'));
  assert.equal(card.querySelector('[data-export-copy]'), null);
  assert.equal(card.querySelector('[data-export-save]'), null);
});

test('expanded remedy card exposes steps, trace and sources', async () => {
  await bootApp({ profile: PROFILE });
  click('[data-view="remedies"]');
  await waitFor(() => document.querySelector('.remedy-card'), { timeout: 30000, label: 'remedies' });
  click(document.querySelector('[data-remedy-toggle]'));
  await waitFor(() => document.querySelector('.remedy-card.is-expanded .remedy-steps'), { timeout: 10000, label: 'expanded' });
  const card = document.querySelector('.remedy-card.is-expanded');
  assert.ok(card.querySelector('.remedy-steps'));
  assert.ok(card.querySelector('.remedy-why-list'));
  assert.ok(card.querySelector('.remedy-sources-disclosure'));
});