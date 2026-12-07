/**
 * Casting: the birth form has to look up a real place, resolve the offset that
 * applied there at that date, cast the chart from the result, and keep it on
 * reload.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bootApp, click, setField, submitForm, savedProfile, text, waitFor, errors,
} from './helpers/app.mjs';

const CAST = {
  name: 'Odette Laurent',
  date: '1985-07-02',
  time: '07:45',
  place: 'Paris, Ile-de-France, France',
  lat: 48.8566,
  lon: 2.3522,
  offset: 2,
  timezone: 'Europe/Paris',
  houseSystem: 'placidus',
  timeUnknown: false,
  sample: false,
};

test('casting a chart after picking a real place uses its coordinates and timezone', async () => {
  await bootApp();
  click('[data-open-birth]');

  setField('#f-name', CAST.name);
  setField('#f-date', CAST.date);
  setField('#f-time', CAST.time);
  setField('#f-place-search', 'Paris');

  /* The picker debounces, then asks the geocoder. */
  const item = await waitFor(
    () => document.querySelector('#place-results .place-item'),
    { label: 'the place lookup to return Paris' },
  );
  assert.match(item.textContent, /Paris/);
  assert.match(item.textContent, /48\.86° N, 2\.35° E/, 'each result carries its coordinates');
  click(item);

  assert.equal(document.querySelector('#f-lat').value, '48.8566');
  assert.equal(document.querySelector('#f-lon').value, '2.3522');
  assert.equal(document.querySelector('#f-timezone').value, 'Europe/Paris');
  assert.equal(document.querySelector('#f-offset').value, '2', 'July 1985 in Paris is UTC+2');
  assert.match(text('#place-chosen'), /UTC\+02:00 at birth/);

  submitForm();
  await waitFor(() => document.querySelector('.db-hero') || document.querySelector('.db-page'),
    { label: 'the dashboard to render after casting' });
  click('[data-view="chart"]');
  await waitFor(() => document.querySelector('.chart-head .who'), { label: 'the chart page' });

  assert.equal(text('.chart-head .who'), CAST.name);
  assert.match(text('.chart-head .meta'), /Paris/);
  assert.match(text('.chart-head .meta'), /UTC\+02:00/);
  assert.doesNotMatch(text('.chart-head .eyebrow'), /noon chart/);
  assert.equal(document.querySelectorAll('table.placements tbody tr').length, 15,
    'twelve bodies, nodes and the Part of Fortune');
  assert.ok(document.querySelector('.wheel-wrap svg'), 'the natal wheel is drawn');
  assert.equal(document.querySelectorAll('.sample-flag').length, 0, 'a real cast is no longer the sample chart');
});

test('the cast chart is saved and survives a reload', async () => {
  await bootApp();
  click('[data-open-birth]');
  setField('#f-name', CAST.name);
  setField('#f-date', CAST.date);
  setField('#f-time', CAST.time);
  setField('#f-place-search', 'Paris');
  click(await waitFor(() => document.querySelector('#place-results .place-item'),
    { label: 'the place lookup to return Paris' }));
  submitForm();
  await waitFor(() => document.querySelector('.db-hero') || document.querySelector('.db-page'),
    { label: 'the dashboard to render after casting' });
  await waitFor(() => savedProfile()?.place === CAST.place, { label: 'the profile to be written to localStorage' });

  const stored = savedProfile();
  assert.equal(stored.name, CAST.name);
  assert.equal(stored.timezone, 'Europe/Paris');
  assert.equal(Number(stored.offset), 2);
  assert.equal(Number(stored.lat), CAST.lat);
  assert.equal(Number(stored.lon), CAST.lon);
  assert.equal(stored.houseSystem, 'placidus');
  assert.equal(stored.sample, false);

  /* A fresh page load reads the same record back. jsdom starts every window
     with empty storage, so the reload hands the saved record to the new page
     exactly as the browser would. */
  const persisted = JSON.parse(JSON.stringify(stored));
  await bootApp({ profile: persisted });
  assert.deepEqual(savedProfile(), persisted, 'the reloaded page keeps the saved record');
  assert.equal(savedProfile().name, CAST.name);
  click('[data-view="chart"]');
  await waitFor(() => document.querySelector('.chart-head .who'), { label: 'the reloaded chart page' });
  assert.equal(text('.chart-head .who'), CAST.name);
  assert.match(text('.chart-head .meta'), /Paris/);
  assert.match(text('.chart-head .meta'), /UTC\+02:00/);
  assert.equal(document.querySelectorAll('table.placements tbody tr').length, 15);
});

test('no unhandled rejections were raised while casting', () => {
  assert.deepEqual(errors, []);
});
