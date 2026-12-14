import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resetDom, stubPlaces, waitFor, click } from './helpers/app.mjs';

const MAIN_URL = new URL('../src/main.js', import.meta.url).href;
let boots = 0;
const PROFILE_KEY = 'cosmoryth.profile.v2';
const SYNASTRY_KEY = 'cosmoryth.synastryB.v1';

const PROFILE_A = {
  name: 'Alex Rivera',
  date: '1990-06-15',
  time: '14:32',
  offset: -4,
  lat: 40.7128,
  lon: -74.006,
  place: 'New York, NY',
  timezone: 'America/New_York',
  houseSystem: 'placidus',
  timeUnknown: false,
  sample: true,
};

const PROFILE_B = {
  name: 'Sam Lee',
  date: '1992-01-10',
  time: '10:00',
  offset: 0,
  lat: 51.5,
  lon: -0.12,
  place: 'London, UK',
  timezone: 'Europe/London',
  houseSystem: 'placidus',
  timeUnknown: false,
  sample: false,
};

async function bootWith(profileA, profileB = null) {
  resetDom();
  stubPlaces();
  localStorage.setItem(PROFILE_KEY, JSON.stringify(profileA));
  if (profileB) localStorage.setItem(SYNASTRY_KEY, JSON.stringify(profileB));
  boots += 1;
  await import(`${MAIN_URL}?boot=${boots}`);
  await waitFor(() => {
    const main = document.querySelector('main');
    return main && !main.querySelector('.loading') && main.textContent.trim().length > 200;
  }, { label: 'the app to finish booting' });
}

test('synastry view prompts for a second chart when none is saved', async () => {
  await bootWith(PROFILE_A);
  click('[data-view="synastry"]');
  const ready = await waitFor(() => document.querySelector('[data-open-synastry-b]'), { label: 'add person B button' });
  assert.ok(ready, 'the add Person B button renders');
});

test('synastry view renders the bi-wheel and inter-aspects for two charts', async () => {
  await bootWith(PROFILE_A, PROFILE_B);
  click('[data-view="synastry"]');
  await waitFor(() => document.querySelector('.wheel-wrap svg'), { label: 'bi-wheel svg' });
  const mainText = (document.querySelector('main')?.textContent || '').replace(/\s+/g, ' ');
  assert.match(mainText, /Inter-aspects/);
  assert.match(mainText, /House overlays/);
});

test('synastry view notes a missing birth time', async () => {
  const approxA = { ...PROFILE_A, timeUnknown: true, time: '' };
  await bootWith(approxA, PROFILE_B);
  click('[data-view="synastry"]');
  await waitFor(() => document.querySelector('.wheel-wrap svg'), { label: 'bi-wheel svg' });
  const mainText = (document.querySelector('main')?.textContent || '').replace(/\s+/g, ' ');
  assert.match(mainText, /birth time unknown/);
});