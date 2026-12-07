/**
 * Saved place, timezone and offset combinations.
 *
 * The form stores three things that can disagree: a place name, the place's
 * IANA timezone and the UTC offset in force at the birth moment. These tests
 * pin the rule for each edit: which fields survive, which are dropped, and
 * which reading the chart then gets.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offsetForLocal } from '../src/lib/timezone.js';
import {
  bootApp, click, setField, submitForm, savedProfile, text, waitFor, errors,
} from './helpers/app.mjs';

const PARIS_SUMMER = {
  name: 'Camille Duret',
  date: '1985-07-02',
  time: '07:45',
  offset: 2,
  lat: 48.8566,
  lon: 2.3522,
  place: 'Paris, Ile-de-France, France',
  timezone: 'Europe/Paris',
  houseSystem: 'placidus',
  timeUnknown: false,
  sample: false,
};

test('offsets follow the place timezone at the birth date, not today', () => {
  /* Both hemispheres, both sides of DST, plus a zone with no DST at all. */
  assert.equal(offsetForLocal('Europe/Paris', 1985, 7, 2, 7, 45), 2);
  assert.equal(offsetForLocal('Europe/Paris', 1985, 1, 2, 7, 45), 1);
  assert.equal(offsetForLocal('America/New_York', 1990, 7, 15, 12, 0), -4);
  assert.equal(offsetForLocal('America/New_York', 1990, 1, 15, 12, 0), -5);
  assert.equal(offsetForLocal('Australia/Sydney', 1990, 1, 15, 12, 0), 11);
  assert.equal(offsetForLocal('Australia/Sydney', 1990, 7, 15, 12, 0), 10);
  assert.equal(offsetForLocal('Asia/Kathmandu', 1990, 7, 15, 12, 0), 5.75);
  /* Inside the spring-forward gap the resolved offset is the post-transition one. */
  assert.equal(offsetForLocal('America/New_York', 2024, 3, 10, 1, 30), -5);
  assert.equal(offsetForLocal('America/New_York', 2024, 3, 10, 3, 30), -4);
});

test('changing the birth date re-resolves the offset and keeps the place', async () => {
  await bootApp({ profile: PARIS_SUMMER });
  click('[data-open-birth]');

  assert.equal(document.querySelector('#f-offset').value, '2');
  assert.equal(document.querySelector('#f-timezone').value, 'Europe/Paris');

  setField('#f-date', '1985-01-02');
  assert.equal(document.querySelector('#f-offset').value, '1', 'winter in Paris is UTC+1');
  assert.equal(document.querySelector('#f-place').value, PARIS_SUMMER.place, 'the date edit does not drop the place');
  assert.equal(document.querySelector('#f-timezone').value, 'Europe/Paris');
  assert.match(text('#place-chosen'), /UTC\+01:00 at birth/);

  setField('#f-date', '1985-07-02');
  assert.equal(document.querySelector('#f-offset').value, '2');
});

test('an edited UTC offset keeps the place name but drops its timezone', async () => {
  await bootApp({ profile: PARIS_SUMMER });
  click('[data-open-birth]');

  setField('#f-offset', '5');
  assert.equal(document.querySelector('#f-place').value, PARIS_SUMMER.place);
  assert.equal(document.querySelector('#f-timezone').value, '');
  assert.match(text('#place-chosen'), /UTC\+05:00 entered by hand/);

  submitForm();
  await waitFor(() => document.querySelector('.db-hero') || document.querySelector('.db-page'),
    { label: 'the dashboard to render after casting' });
  const stored = savedProfile();
  assert.equal(stored.place, PARIS_SUMMER.place);
  assert.equal(stored.timezone, '');
  assert.equal(Number(stored.offset), 5);
});

test('editing the coordinates detaches the chart from the picked place', async () => {
  await bootApp({ profile: PARIS_SUMMER });
  click('[data-open-birth]');

  setField('#f-lat', '40.7128');
  assert.equal(document.querySelector('#f-place').value, '');
  assert.equal(document.querySelector('#f-timezone').value, '');
  assert.match(text('#place-chosen'), /Coordinates entered by hand/);

  submitForm();
  await waitFor(() => document.querySelector('.db-hero') || document.querySelector('.db-page'),
    { label: 'the dashboard to render after casting' });
  const stored = savedProfile();
  assert.equal(stored.place, 'Coordinates entered by hand');
  assert.equal(stored.timezone, '');
  assert.equal(Number(stored.lat), 40.7128);
  assert.equal(Number(stored.lon), 2.3522);
});

test('a picked place before a birth date names its zone instead of reading as hand-entered', async () => {
  await bootApp();
  click('[data-open-birth]');

  setField('#f-place-search', 'Paris');
  click(await waitFor(() => document.querySelector('#place-results .place-item'),
    { label: 'the place lookup to return Paris' }));

  const picked = text('#place-chosen');
  assert.match(picked, /Europe\/Paris/);
  assert.match(picked, /offset resolves once the birth date is entered/);
  assert.doesNotMatch(picked, /entered by hand/, 'a picked place is not hand-entered');

  /* Once the date is there, the zone resolves to the real offset at birth. */
  setField('#f-date', '1985-01-02');
  assert.match(text('#place-chosen'), /UTC\+01:00 at birth/);
});

test('clearing the place also clears its timezone', async () => {
  await bootApp({ profile: PARIS_SUMMER });
  click('[data-open-birth]');

  assert.equal(document.querySelector('#f-timezone').value, 'Europe/Paris');
  click('[data-clear-place]');
  assert.equal(document.querySelector('#f-place').value, '');
  assert.equal(document.querySelector('#f-timezone').value, '');
  assert.match(text('#place-chosen'), /Search for the city/);
});

test('no unhandled rejections were raised while editing the form', () => {
  assert.deepEqual(errors, []);
});
