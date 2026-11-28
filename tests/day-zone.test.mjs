/**
 * The day boundary.
 *
 * Days used to turn over at the birth place's midnight, so a reader born in
 * Lagos but living in London got Lagos "today", Lagos colours and a Lagos
 * digest hour. The device's zone now decides; the birth place is the fallback
 * for runtimes that cannot name one.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dayZone, dayZoneNote, deviceZone, todayIn,
} from '../src/lib/timezone.js';
import { computeDigest } from '../server/digest.js';
import { bootApp, click, waitFor, errors } from './helpers/app.mjs';

const LAGOS_BORN = {
  name: 'Ada Obi',
  date: '1990-06-15',
  time: '12:00',
  offset: 1,
  lat: 6.5244,
  lon: 3.3792,
  place: 'Lagos, Nigeria',
  timezone: 'Africa/Lagos',
  houseSystem: 'placidus',
  timeUnknown: false,
  sample: false,
};

const pad = (n) => String(n).padStart(2, '0');
const isoToday = (tz) => {
  const w = todayIn(tz);
  return `${w.year}-${pad(w.month)}-${pad(w.day)}`;
};

test('the device zone wins over the birth place', () => {
  const zone = dayZone({ timezone: 'Africa/Lagos' }, 'Europe/London');
  assert.equal(zone.tz, 'Europe/London');
  assert.equal(zone.source, 'device');
  assert.match(dayZoneNote(zone), /Europe\/London - your device's timezone/);
});

test('the birth place is the fallback when the device cannot name a zone', () => {
  const zone = dayZone({ timezone: 'Africa/Lagos' }, '');
  assert.equal(zone.tz, 'Africa/Lagos');
  assert.equal(zone.source, 'birthplace');
  assert.match(dayZoneNote(zone), /birth place/);
});

test('the saved UTC offset is the last fallback', () => {
  const zone = dayZone({ offset: 1 }, '');
  assert.deepEqual(zone, { tz: '', source: 'offset' });
  assert.match(dayZoneNote(zone), /saved UTC offset/);
});

test('the runtime reports a usable device zone', () => {
  const tz = deviceZone();
  assert.ok(tz === '' || dayZone({}, tz).source === 'device');
});

test('the dashboard names the zone the day follows', async () => {
  await bootApp({ profile: LAGOS_BORN });
  const zone = dayZone(LAGOS_BORN);
  const note = await waitFor(() => document.querySelector('.db-zone'),
    { label: 'the dashboard day-zone line' });

  assert.equal(note.textContent.replace(/\s+/g, ' ').trim(), dayZoneNote(zone));
  if (zone.source === 'device') {
    assert.match(note.textContent, new RegExp(zone.tz.replace('/', '\\/')));
    if (zone.tz !== 'Africa/Lagos') {
      assert.doesNotMatch(note.textContent, /Africa\/Lagos/,
        'the birth place is not the zone in use when the device provides one');
    }
  }
});

test('the calendar starts today in the device zone, not the birth place', async () => {
  await bootApp({ profile: LAGOS_BORN });
  click('[data-view="calendar"]');
  await waitFor(() => document.querySelectorAll('.cal-grid .day[data-iso]').length >= 28,
    { label: 'the calendar grid' });

  const zone = dayZone(LAGOS_BORN);
  const note = document.querySelector('.cal-zone');
  assert.ok(note, 'the calendar names its day zone');
  assert.equal(note.textContent.replace(/\s+/g, ' ').trim(), dayZoneNote(zone));

  const expected = zone.tz ? isoToday(zone.tz) : isoToday(undefined);
  const todayCell = document.querySelector('.day.today[data-iso]');
  assert.equal(todayCell?.getAttribute('data-iso'), expected);
});

test('the digest hour follows the device zone the app sends', () => {
  const when = new Date('2025-12-31T23:30:00Z');
  const london = computeDigest({ ...LAGOS_BORN, dayTimezone: 'Europe/London' }, when);
  const lagos = computeDigest({ ...LAGOS_BORN }, when);

  assert.equal(london.iso, '2025-12-31', 'London is still on the 31st');
  assert.equal(london.offset, 0);
  assert.equal(lagos.iso, '2026-01-01', 'Lagos has already crossed midnight');
  assert.equal(lagos.offset, 1);
  /* An unreadable stored zone must not lose the subscriber. */
  assert.equal(computeDigest({ ...LAGOS_BORN, dayTimezone: 'Not/AZone' }, when).iso, '2026-01-01');
});

test('no unhandled rejections were raised while reading the day zone', () => {
  assert.deepEqual(errors, []);
});
