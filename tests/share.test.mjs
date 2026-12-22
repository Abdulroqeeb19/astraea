/**
 * Retirement of the birth-data share link.
 *
 * The app no longer builds links that carry a profile, so the codec is gone.
 * What remains is the read-only decoder, because links already sent must keep
 * working, and the saved image that replaced the link.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as share from '../src/lib/share.js';
import { profileFromHash } from '../src/lib/share.js';
import { chartImageSvg, chartImageName } from '../src/lib/chart-image.js';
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

/* A link in the old format, built here rather than by the app. */
const token = (fields) => Buffer.from(JSON.stringify(fields)).toString('base64url');
const legacyFields = (profile = LONDON) => ({
  v: 1,
  n: profile.name,
  d: profile.date,
  t: profile.time,
  o: profile.offset,
  la: profile.lat,
  lo: profile.lon,
  p: profile.place,
  tz: profile.timezone,
  h: profile.houseSystem === 'whole' ? 'w' : 'p',
  u: !!profile.timeUnknown,
});
const legacyHash = (profile = LONDON) => `#chart&c=${token(legacyFields(profile))}`;

test('nothing in the app can build a birth-data link any more', () => {
  assert.equal('shareUrl' in share, false, 'shareUrl is gone');
  assert.equal('encodeShare' in share, false, 'encodeShare is gone');
  assert.deepEqual(Object.keys(share), ['profileFromHash']);
});

test('an old link still decodes to the chart it carried', () => {
  const back = profileFromHash(legacyHash());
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

test('whole-sign houses and an unknown birth time survive an old link', () => {
  const back = profileFromHash(legacyHash({ ...LONDON, houseSystem: 'whole', time: '12:00', timeUnknown: true }));
  assert.equal(back.houseSystem, 'whole');
  assert.equal(back.timeUnknown, true);
  assert.equal(back.time, '12:00');
});

test('hashes that are not legacy links are ignored', () => {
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
  assert.equal(profileFromHash(`#chart&c=${token(bad[0])}`), null, 'impossible date');
  assert.equal(profileFromHash(`#chart&c=${token(bad[1])}`), null, 'latitude out of range');
  assert.equal(profileFromHash(`#chart&c=${token(bad[2])}`), null, 'longitude out of range');
  assert.equal(profileFromHash(`#chart&c=${token(bad[3])}`), null, 'offset out of range');
  assert.equal(profileFromHash(`#chart&c=${token(bad[5])}`), null, 'unknown payload version');
  assert.equal(profileFromHash(`#chart&c=${token(bad[6])}`), null, 'missing payload version');

  const zone = profileFromHash(`#chart&c=${token(bad[4])}`);
  assert.ok(zone, 'a bad timezone does not sink the chart');
  assert.equal(zone.timezone, '', 'the unknown zone is dropped');
});

test('opening an old link casts that chart and leaves the saved profile alone', async () => {
  const saved = { ...LONDON, name: 'Saved Person', place: 'Paris, France', timezone: 'Europe/Paris', lat: 48.8566, lon: 2.3522 };
  await bootApp({ profile: saved, url: `http://localhost/${legacyHash()}` });

  await waitFor(() => document.querySelector('.shared-note'), { label: 'the legacy-link note' });
  assert.equal(text('.who'), LONDON.name);
  assert.equal(document.querySelector('nav.subtabs .tab.active')?.dataset.view, 'chart');
  assert.equal(text('.shared-note').includes('legacy share link'), true);
  assert.equal(savedProfile().name, 'Saved Person', 'the recipient\'s own chart is untouched');
});

test('a broken link falls back to the saved chart instead of failing', async () => {
  await bootApp({ profile: LONDON, url: 'http://localhost/#chart&c=notarealtoken' });
  assert.equal(savedProfile().name, LONDON.name, 'the saved chart still loads');
  assert.equal(document.querySelector('nav.subtabs .tab.active')?.dataset.view, 'today', 'it lands on the dashboard, not a chart');
  assert.equal(document.querySelector('.shared-note'), null, 'no legacy note for a broken link');
  assert.equal(errors.length, 0, String(errors[0] || ''));
});

test('the chart page offers a saved image, and writes no link', async () => {
  await bootApp({ profile: LONDON });
  click('[data-view="chart"]');
  assert.equal(document.querySelector('[data-share-link]'), null, 'the copy-link action is gone');
  const button = document.querySelector('[data-save-image]');
  assert.ok(button, 'the save-image action is on the chart page');
  assert.equal(button.textContent.trim(), 'Save image');
  assert.equal(window.location.hash, '', 'the chart page leaves the address alone');
  assert.equal(errors.length, 0, String(errors[0] || ''));
});

test('the chart image is a standalone, sized wheel with no birth data on it', () => {
  const svg = chartImageSvg('<svg viewBox="0 0 660 660" role="img"><circle cx="330" cy="330" r="9" /></svg>');
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="1320" height="1320" viewBox="0 0 660 660">/);
  assert.match(svg, /<rect width="660" height="660" fill="#0a0e1f" \/>/);
  assert.match(svg, /<circle cx="330" cy="330" r="9" \/>/);
  assert.equal((svg.match(/<svg/g) || []).length, 1, 'the wrapper replaces the wheel svg tag, not nests it');
  assert.ok(svg.trim().endsWith('</svg>'));
  assert.doesNotMatch(svg, /Ada|1990|London/, 'no name, date or place is printed on the image');

  assert.equal(chartImageName(LONDON), 'cosmoryth-ada-lovelace.png');
  assert.equal(chartImageName({}), 'cosmoryth-chart.png');
  assert.equal(chartImageName({ name: '  Ada / Lovelace!!  ' }), 'cosmoryth-ada-lovelace.png');
});
