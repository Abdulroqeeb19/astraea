/**
 * Share links: the codec, the boot path and the copy action.
 *
 * The codec is pure, so most checks run without a DOM. The integration checks
 * boot the real app with a share hash in the URL, which is exactly what a
 * recipient's browser does.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeShare, profileFromHash, shareUrl } from '../src/lib/share.js';
import {
  bootApp, click, errors, waitFor, text, savedProfile,
} from './helpers/app.mjs';

const LONDON = {
  name: 'Ada Lovelace',
  date: '1990-06-15',
  time: '14:32',
  offset: 1,
  lat: 51.5074,
  lon: -0.1278,
  place: 'London, England',
  timezone: 'Europe/London',
  houseSystem: 'placidus',
  timeUnknown: false,
  sample: false,
};

const roundTrip = (profile) => profileFromHash(shareUrl(profile, 'https://example.test/astraea/'));
const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');

test('the codec preserves the fields that change a chart', () => {
  const back = roundTrip(LONDON);
  assert.ok(back, 'the link decodes to a profile');
  assert.equal(back.name, LONDON.name);
  assert.equal(back.date, LONDON.date);
  assert.equal(back.time, LONDON.time);
  assert.equal(back.offset, LONDON.offset);
  assert.equal(back.lat, LONDON.lat);
  assert.equal(back.lon, LONDON.lon);
  assert.equal(back.place, LONDON.place);
  assert.equal(back.timezone, LONDON.timezone);
  assert.equal(back.houseSystem, 'placidus');
  assert.equal(back.timeUnknown, false);
  assert.equal(back.sample, false, 'a shared chart is not the reader\'s sample chart');
});

test('whole-sign houses and an unknown birth time survive the link', () => {
  const back = roundTrip({ ...LONDON, houseSystem: 'whole', time: '12:00', timeUnknown: true });
  assert.equal(back.houseSystem, 'whole');
  assert.equal(back.timeUnknown, true);
  assert.equal(back.time, '12:00');
});

test('the link keeps any existing query string and drops the old hash', () => {
  const url = shareUrl(LONDON, 'https://example.test/app?ref=mail#today');
  assert.ok(url.startsWith('https://example.test/app?ref=mail#chart&c='), url);
  assert.ok(profileFromHash(url.slice(url.indexOf('#'))));
});

test('hashes that are not share links are ignored', () => {
  for (const hash of ['', '#today', '#chart', '#chart&c=', '#chart&c=short', '#transits']) {
    assert.equal(profileFromHash(hash), null, hash);
  }
});

test('a hand-edited token cannot smuggle a bad date, place or offset', () => {
  const bad = [
    { v: 1, d: '1990-02-31', la: 10, lo: 10, o: 0 },
    { v: 1, d: '1990-06-15', la: 91, lo: 10, o: 0 },
    { v: 1, d: '1990-06-15', la: 10, lo: -181, o: 0 },
    { v: 1, d: '1990-06-15', la: 10, lo: 10, o: 20 },
    { v: 1, d: '1990-06-15', la: 10, lo: 10, o: 0, tz: 'Not/AZone' },
    { v: 2, d: '1990-06-15', la: 10, lo: 10, o: 0 },
    { n: 'no version', d: '1990-06-15', la: 10, lo: 10, o: 0 },
  ];
  assert.equal(profileFromHash(`#chart&c=${b64(bad[0])}`), null, 'impossible date');
  assert.equal(profileFromHash(`#chart&c=${b64(bad[1])}`), null, 'latitude out of range');
  assert.equal(profileFromHash(`#chart&c=${b64(bad[2])}`), null, 'longitude out of range');
  assert.equal(profileFromHash(`#chart&c=${b64(bad[3])}`), null, 'offset out of range');
  assert.equal(profileFromHash(`#chart&c=${b64(bad[5])}`), null, 'unknown payload version');
  assert.equal(profileFromHash(`#chart&c=${b64(bad[6])}`), null, 'missing payload version');

  const zone = profileFromHash(`#chart&c=${b64(bad[4])}`);
  assert.ok(zone, 'a bad timezone does not sink the chart');
  assert.equal(zone.timezone, '', 'the unknown zone is dropped');
});

test('opening a share link casts that chart and leaves the saved profile alone', async () => {
  const saved = { ...LONDON, name: 'Saved Person', place: 'Paris, France', timezone: 'Europe/Paris', lat: 48.8566, lon: 2.3522 };
  const url = shareUrl(LONDON, 'http://localhost/');
  await bootApp({ profile: saved, url });

  await waitFor(() => document.querySelector('.shared-note'), { label: 'the shared-chart note' });
  assert.equal(text('.who'), LONDON.name);
  assert.equal(document.querySelector('.tab.active')?.dataset.view, 'chart');
  assert.equal(text('.shared-note').includes('share link'), true);
  assert.equal(savedProfile().name, 'Saved Person', 'the recipient\'s own chart is untouched');
});

test('the chart page copies a link that rebuilds the same chart', async () => {
  await bootApp({ profile: LONDON });
  click('[data-view="chart"]');
  assert.ok(document.querySelector('[data-share-link]'), 'the copy button is on the chart page');

  let copied = '';
  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (value) => { copied = value; } },
  });

  click('[data-share-link]');
  await waitFor(() => copied, { label: 'the clipboard write' });
  await waitFor(() => document.querySelector('#share-status').textContent.includes('Link copied'), { label: 'the confirmation' });

  const hash = copied.slice(copied.indexOf('#'));
  assert.ok(hash.startsWith('#chart&c='), hash);
  const back = profileFromHash(hash);
  assert.equal(back.name, LONDON.name);
  assert.equal(back.date, LONDON.date);
  assert.equal(back.offset, LONDON.offset);
  assert.equal(back.place, LONDON.place);
  assert.equal(back.houseSystem, LONDON.houseSystem);
  assert.equal(errors.length, 0, String(errors[0] || ''));
});

test('a broken share link falls back to the saved chart instead of failing', async () => {
  await bootApp({ profile: LONDON, url: 'http://localhost/#chart&c=notarealtoken' });
  assert.equal(savedProfile().name, LONDON.name, 'the saved chart still loads');
  assert.equal(document.querySelector('.tab.active')?.dataset.view, 'today', 'it lands on the dashboard, not a chart');
  assert.equal(document.querySelector('.shared-note'), null, 'no shared-chart note for a broken link');
  assert.equal(errors.length, 0, String(errors[0] || ''));
});
