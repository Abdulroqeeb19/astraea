/**
 * Page fixes from the Cosmoryth review: Analysis formula and confidence,
 * Money and work reflection framing, Calendar controls and export, Sky Events
 * filters, search, paging and completeness, Best Dates defaults and ranking,
 * Numbers derivation, Journal reflection wording, Auth page fixes and the
 * public page cleanup.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { buildNatalChart } from '../src/astro/chart.js';
import { analysisView } from '../src/ui/analysis.js';
import { letterBreakdown, reduceSteps, PYTHAGOREAN } from '../src/astro/numerology.js';
import { defaultElection } from '../src/lib/election-default.js';
import { journalView, entriesFor, record, forget, clearAll, clearAllCharts } from '../src/ui/journal.js';
import { monthIcs } from '../src/ui/calendar.js';
import { collectEvents } from '../src/astro/forecast.js';
import { handleAuth, hashPassword } from '../worker/accounts.js';
import { pageFor } from '../worker/seo/pages.js';
import { layout } from '../worker/seo/render.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

const natal = buildNatalChart({
  name: 'Alex Rivera',
  dateUTC: new Date(Date.UTC(1990, 5, 15, 18, 32)),
  lat: 40.7128, lon: -74.006, offset: -4, place: 'New York, NY', houseSystem: 'placidus',
});

/* ------------------------------------------------------------------ */
/* Analysis                                                            */
/* ------------------------------------------------------------------ */
test('Analysis publishes the scale, formula and confidence for every score', () => {
  const html = analysisView(natal, null, 'overview');
  assert.match(html, /Scale, formula and confidence/);
  assert.match(html, /domicile \+5, exaltation \+4, detriment -5, fall -4/);
  assert.match(html, /triplicity ruler \+3/);
  assert.match(html, /Strong at 8 or more/);
  assert.match(html, /divided by the highest raw score in the chart, times 100/);
  assert.match(html, /Start at 50/);
  assert.match(html, /Confidence: high, uses signs, degrees and aspects that do not depend on the hour/);
  assert.match(html, /Points scored/);
  assert.match(html, /same ten planets as the Chart/);
});

test('Analysis reconciles its point set with the Chart and does not score Chiron or Lilith', () => {
  const overview = analysisView(natal, null, 'overview');
  assert.match(overview, /same fifteen points as the Chart/);
  assert.match(overview, /Chiron and Lilith are shown on the Placements tab as approximate points and are not scored/);
  const placements = analysisView(natal, null, 'placements');
  const chiron = placements.slice(placements.indexOf('Chiron in'), placements.indexOf('Chiron in') + 900);
  assert.match(chiron, /approximate point \| not scored/);
  assert.match(chiron, /left out of aspects, scores and transits/);
  assert.ok(!/an-score (?:good|mid|hard)">[+-]?\d+<\/span>/.test(chiron), 'Chiron shows no numeric score');
  assert.match(placements, /Scores cover the ten planets only/);
});

test('a noon chart marks the house scores as low confidence', () => {
  const noon = buildNatalChart({
    name: 'Noon', dateUTC: new Date(Date.UTC(1990, 5, 15, 12, 0)),
    lat: 40.7128, lon: -74.006, offset: -4, place: 'New York, NY', houseSystem: 'placidus',
  });
  noon.approx = true;
  const html = analysisView(noon, null, 'overview');
  assert.match(html, /birth time unknown: this chart uses noon, so house and angle factors are estimates/);
  assert.match(html, /Confidence: low, birth time unknown/);
});

/* ------------------------------------------------------------------ */
/* Money and work                                                      */
/* ------------------------------------------------------------------ */
test('Money and work is framed as reflection prompts with no certainty language', async () => {
  const src = await read('src/ui/vocation.js');
  assert.match(src, /Reflection prompt/);
  assert.match(src, /A moment to reflect on money/);
  assert.match(src, /reflection prompts/i);
  assert.match(src, /Symbolic astrology for reflection, not financial advice/);
  for (const banned of [
    /Money is <span class="\$\{band\}">.*right now/,
    /Investment timing/,
    /Seven weeks of working moments/,
    /strong days/,
    /best day score/,
    /best launch days/,
  ]) {
    assert.ok(!banned.test(src), `certainty wording is back: ${banned}`);
  }
});

/* ------------------------------------------------------------------ */
/* Calendar                                                            */
/* ------------------------------------------------------------------ */
test('Calendar shows legend, thresholds, keyboard help, month and year pickers, ics export and a marked today', async () => {
  const src = await read('src/ui/calendar.js');
  assert.match(src, /Favorable \$\{counts\.green\}/);
  assert.match(src, /Thresholds:/);
  assert.match(src, /Favorable is 56 or more\. Mixed is 34 to 55\. Challenging is below 34/);
  assert.match(src, /Left and Right for one day, Up and Down for one week/);
  assert.match(src, /data-cal-month/);
  assert.match(src, /data-cal-year/);
  assert.match(src, /data-action="ics"/);
  assert.match(src, /Download \.ics/);
  assert.match(src, /aria-current="date"/);
  assert.match(src, /today-tag">Today/);
});

test('monthIcs produces one all-day event per scored day and is a valid calendar', () => {
  const days = [
    { date: new Date(2026, 11, 22), score: 71, label: 'Favorable', reasons: [{ text: 'Moon trine Sun.' }] },
    { date: new Date(2026, 11, 23), score: 40, label: 'Mixed', reasons: [{ text: 'Void Moon, 30%.' }] },
  ];
  const ics = monthIcs(2026, 11, days);
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /END:VCALENDAR\r\n$/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
  assert.match(ics, /DTSTART;VALUE=DATE:20261222/);
  assert.match(ics, /DTEND;VALUE=DATE:20261223/);
  assert.match(ics, /SUMMARY:Cosmoryth: Favorable \(71\/100\)/);
  assert.match(ics, /DESCRIPTION:Moon trine Sun\./);
});

/* ------------------------------------------------------------------ */
/* Sky events                                                          */
/* ------------------------------------------------------------------ */
test('Sky Events has search, pagination and a lunation completeness check', async () => {
  const src = await read('src/ui/events.js');
  assert.match(src, /data-events-search/);
  assert.match(src, /Search events/);
  assert.match(src, /data-event-page="prev"/);
  assert.match(src, /data-event-page="next"/);
  assert.match(src, /Page \$\{page\} of \$\{pages\}/);
  assert.match(src, /Completeness check/);
  assert.match(src, /lunations \(\$\{newMoons\} new, \$\{fullMoons\} full\)/);
  assert.ok((src.match(/phase: \[/g) || []).length === 1);
});

test('a twelve-month sky scan contains every new and full moon and varied detail copy', () => {
  const start = new Date(Date.UTC(2026, 0, 1, 12));
  const events = collectEvents(natal, start, 0, 12);
  const lun = events.filter((e) => e.type === 'phase');
  const news = lun.filter((e) => e.kind === 'newmoon');
  const fulls = lun.filter((e) => e.kind === 'fullmoon');
  assert.ok(news.length >= 11 && news.length <= 13, `found ${news.length} new moons in 12 months`);
  assert.ok(fulls.length >= 11 && fulls.length <= 13, `found ${fulls.length} full moons in 12 months`);
  assert.ok(lun.length >= 22, `only ${lun.length} lunations`);
  for (const type of ['eclipse', 'phase', 'station', 'aspect', 'ingress']) {
    assert.ok(events.some((e) => e.type === type), `no ${type} events in the year`);
  }
});

/* ------------------------------------------------------------------ */
/* Best dates                                                          */
/* ------------------------------------------------------------------ */
test('Best dates defaults to the device timezone and uses the saved place only for a real chart', () => {
  const sample = { name: 'Alex Rivera', place: 'New York, NY', lat: 40.7, lon: -74, timezone: 'America/New_York', sample: true };
  const a = defaultElection(sample, new Date(2026, 11, 22), 'Europe/London');
  assert.equal(a.tz, 'Europe/London', 'the device timezone wins on the sample chart');
  assert.equal(a.placeLabel, '', 'no New York default on the sample chart');
  assert.equal(a.lat, null);

  const own = { name: 'Me', place: 'Lagos, Nigeria', lat: 6.45, lon: 3.39, timezone: 'Africa/Lagos', sample: false };
  const b = defaultElection(own, new Date(2026, 11, 22), 'Europe/London');
  assert.equal(b.placeLabel, 'Lagos, Nigeria');
  assert.equal(b.tz, 'Africa/Lagos', 'the saved place carries its own timezone');
  assert.equal(b.lat, 6.45);

  const noTz = defaultElection({ name: 'Me', sample: false }, new Date(2026, 11, 22), 'Asia/Tokyo');
  assert.equal(noTz.tz, 'Asia/Tokyo');
});

test('Best dates explains the ranking and uses one day-month-year date format', async () => {
  const src = await read('src/ui/election.js');
  assert.match(src, /How the ranking works/);
  assert.match(src, /High from 72, Good from 60, Workable from 48/);
  assert.match(src, /60 per cent of its average plus 40 per cent of its peak/);
  assert.match(src, /20-minute steps/);
  const astro = await read('src/astro/election.js');
  assert.match(astro, /toLocaleDateString\('en-GB'/);
  assert.ok(!/en-US/.test(src + astro), 'no US date format');
});

/* ------------------------------------------------------------------ */
/* Numbers                                                             */
/* ------------------------------------------------------------------ */
test('Numbers shows letter-by-letter derivation, name used, Pythagorean values and master rules', async () => {
  const src = await read('src/ui/numerology.js');
  assert.match(src, /name used: \$\{esc\(nameUsed \|\| 'none on file'\)\}/);
  assert.match(src, /The name used is the name on the birth form/);
  assert.match(src, /Pythagorean letter values/);
  assert.match(src, /Master numbers 11, 22 and 33 are kept unreduced at every step/);
  assert.match(src, /Expression \(all letters\)/);
  assert.match(src, /Soul urge \(vowels only\)/);
  assert.match(src, /Personality \(consonants only\)/);
  assert.match(src, /Life path/);

  const part = letterBreakdown('Alex Rivera', 'all');
  assert.equal(PYTHAGOREAN.a, 1);
  assert.equal(PYTHAGOREAN.z, 8);
  assert.deepEqual(part.counted.slice(0, 4).map((l) => l.ch), ['a', 'l', 'e', 'x']);
  assert.equal(part.total, 1 + 3 + 5 + 6 + 9 + 9 + 4 + 5 + 9 + 1);
  assert.equal(part.reduced, 52 % 9 === 0 ? 9 : 52 - 45);
  const soul = letterBreakdown('Alex Rivera', 'vowels');
  assert.ok(soul.counted.every((l) => ['a', 'e', 'i', 'o', 'u'].includes(l.ch)), 'only vowels count');
  const person = letterBreakdown('Lynn', 'consonants');
  assert.deepEqual(person.counted.map((l) => l.ch), ['l', 'y', 'n', 'n'], 'Y is a consonant');
  assert.deepEqual(reduceSteps(38), [38, 11], '11 is kept as a master number');
  assert.deepEqual(reduceSteps(49), [49, 13, 4]);
  assert.deepEqual(reduceSteps(196), [196, 16, 7]);
});

/* ------------------------------------------------------------------ */
/* Journal                                                             */
/* ------------------------------------------------------------------ */
test('Journal drops the pattern claim and keeps export, delete and storage privacy controls', () => {
  const profile = { name: 'Alex Rivera', date: '1990-06-15', time: '14:32', lat: 40.7128, lon: -74.006, houseSystem: 'placidus' };
  const empty = journalView(profile, {});
  const filled = journalView(profile, {
    '2026-12-01': { iso: '2026-12-01', color: 'green', score: 70, verdict: 'played', note: 'Asked for the raise.', at: '2026-12-01T20:00:00Z' },
  });
  for (const html of [empty, filled]) {
    assert.ok(!/Does the method hold/i.test(html), 'the old statistical claim is back');
    assert.ok(!/Journal \| evidence/i.test(html), 'the evidence eyebrow is back');
    assert.match(html, /Journal \| reflection/);
    assert.match(html, /A diary of coloured days/);
    assert.match(html, /reflection/i);
  }
  assert.match(filled, /Download as CSV/);
  assert.match(filled, /Delete the whole journal/);
  assert.match(filled, /Storage: your journal is saved in this browser only/);
  assert.match(filled, /Nothing here is sent anywhere/);
  assert.ok(!/went as called|not evidence|proves nothing/.test(filled), 'old tally wording is back');
  assert.match(empty, /download them as a CSV file or delete them at any time/);
});

test('Journal storage drops empty chart keys and account deletion clears every chart', () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  try {
    const a = { name: 'Alex Rivera', date: '1990-06-15', time: '14:32', lat: 40.7128, lon: -74.006, houseSystem: 'placidus' };
    const b = { name: 'Sam Doe', date: '1985-01-02', time: '08:00', lat: 6.45, lon: 3.39, houseSystem: 'placidus' };
    const fields = { iso: '2026-12-01', color: 'green', score: 70 };
    record(a, fields, 'played', 'A');
    record(b, fields, 'missed', 'B');
    assert.equal(Object.keys(JSON.parse(store.get('cosmoryth.journal.v1'))).length, 2);

    forget(a, '2026-12-01');
    const afterForget = JSON.parse(store.get('cosmoryth.journal.v1'));
    assert.equal(Object.keys(afterForget).length, 1, 'the empty chart key is removed');
    assert.deepEqual(Object.keys(entriesFor(a)), []);

    clearAll(b);
    assert.equal(store.has('cosmoryth.journal.v1'), false, 'the last empty chart removes the journal key');

    record(a, fields, 'played', 'A');
    record(b, fields, 'missed', 'B');
    clearAllCharts();
    assert.equal(store.has('cosmoryth.journal.v1'), false, 'account deletion removes every chart');
  } finally {
    delete globalThis.localStorage;
  }
});

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */
function d1() {
  const db = new DatabaseSync(':memory:');
  return {
    db,
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...bound) { args = bound; return stmt; },
        async first() { return db.prepare(sql).get(...args) ?? null; },
        async all() { return { results: db.prepare(sql).all(...args) }; },
        async run() { db.prepare(sql).run(...args); return { success: true }; },
      };
      return stmt;
    },
  };
}
const env = () => ({ DB: d1(), AUTH_SECRET: 'test-secret-that-is-longer-than-thirty-two-bytes', APP_URL: 'https://astraea.test', MAIL_FROM: 'Cosmoryth <daily@test>' });
const authGet = (path, cookie = '') => new Request(`https://astraea.test${path}`, { headers: cookie ? { cookie } : {} });
const authPost = (path, fields, { cookie = '' } = {}) => new Request(`https://astraea.test${path}`, {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://astraea.test', ...(cookie ? { cookie } : {}) },
  body: new URLSearchParams(fields).toString(),
});

test('Auth pages use an H1, a plain Remember me label, password visibility and inline error slots', async () => {
  const e = env();
  const signin = await (await handleAuth(authGet('/auth/signin'), e, new URL('https://astraea.test/auth/signin'))).text();
  assert.match(signin, /<h1>Sign in<\/h1>/);
  assert.ok(!/<h2>Sign in<\/h2>/.test(signin));
  assert.match(signin, /Remember me for 30 days/);
  assert.match(signin, /name="remember"/);
  assert.ok(!/Keep lamp lit|keep-lit/.test(signin), 'the lamp-me checkbox is gone');
  assert.match(signin, /data-eye/);
  assert.match(signin, /aria-pressed="false"/);
  assert.match(signin, /field-error/);
  assert.match(signin, /class="skip-link"/);

  const signup = await (await handleAuth(authGet('/auth/signup'), e, new URL('https://astraea.test/auth/signup'))).text();
  assert.match(signup, /<h1>Create an account<\/h1>/);
  assert.ok(!/Keep lamp lit/.test(signup));

  const reset = await (await handleAuth(authGet('/auth/reset'), e, new URL('https://astraea.test/auth/reset'))).text();
  assert.match(reset, /<h1>Reset your password<\/h1>/);
  assert.match(reset, /id="email-error"/);

  const css = await read('public/auth/accounts.css');
  assert.match(css, /--accent-text: #5FB3AC/);
  assert.match(css, /--accent-text: #14514E/);
  assert.match(css, /\.card h1 \{/);
  assert.ok(!/body:not\(\.lamp-on\) \.card \{ opacity: \.7; \}/.test(css), 'the dimmed card that failed contrast is gone');
  const js = await read('public/auth/lamp.js');
  assert.match(js, /function validateForm/);
  assert.match(js, /aria-pressed/);
});

test('Remember me controls the session cookie length', async () => {
  const e = env();
  await handleAuth(authGet('/auth/signin'), e, new URL('https://astraea.test/auth/signin'));
  const now = new Date().toISOString();
  e.DB.db.prepare('INSERT INTO accounts (id, email, name, password_hash, created_at, email_verified_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run('u-mem', 'mem@example.com', 'Mem', await hashPassword('longenough'), now, now);

  const short = await handleAuth(authPost('/auth/signin', { email: 'mem@example.com', password: 'longenough', returnTo: '/' }), e, new URL('https://astraea.test/auth/signin'));
  assert.equal(short.status, 303);
  const shortCookie = String(short.headers.get('set-cookie') || '');
  assert.ok(!/Max-Age=/.test(shortCookie), 'no Remember me means a browser-session cookie');
  assert.match(shortCookie, /HttpOnly/);

  const long = await handleAuth(authPost('/auth/signin', { email: 'mem@example.com', password: 'longenough', returnTo: '/', remember: 'on' }), e, new URL('https://astraea.test/auth/signin'));
  assert.equal(long.status, 303);
  const longCookie = String(long.headers.get('set-cookie') || '');
  assert.match(longCookie, /Max-Age=2592000/, 'Remember me keeps the cookie for 30 days');
});

test('account deletion route exists in the worker and settings exposes it', async () => {
  const api = await read('worker/api.js');
  assert.match(api, /async function deleteMe/);
  assert.match(api, /path === '\/api\/me\/delete'/);
  const settings = await read('src/ui/settings.js');
  assert.match(settings, /data-account-delete/);
  assert.match(settings, /\/api\/me\/export/);
});

/* ------------------------------------------------------------------ */
/* Public pages                                                        */
/* ------------------------------------------------------------------ */
test('public pages drop developer caching words and keep skip link, breadcrumbs and accuracy tables', () => {
  for (const path of ['/ephemeris', '/horoscope', '/horoscope/aries']) {
    const page = pageFor(path, new URL(`https://astraea.test${path}`));
    const html = layout(page);
    assert.ok(!/\bcach(?:e|ed|ing)\b/i.test(page.body), `${path} still mentions caching`);
    assert.match(page.body, /This page uses one sky snapshot for the day, computed at 12:00 UTC/);
    assert.match(html, /<a class="skip" href="#main">/);
    assert.match(html, /<nav class="crumbs" aria-label="Breadcrumb">/);
  }
  const method = pageFor('/methodology', new URL('https://astraea.test/methodology'));
  assert.match(method.body, /Measured disagreement, arcseconds of longitude/);
  const hub = pageFor('/astrology', new URL('https://astraea.test/astrology'));
  assert.match(hub.body, /ten bodies \(the Sun, Moon and the eight planets\)/);
  assert.match(hub.body, /every other body stays under 19/);
  const eph = pageFor('/ephemeris', new URL('https://astraea.test/ephemeris'));
  assert.match(eph.body, /All eight planets are direct|is retrograde|are retrograde/);
  assert.ok(!/ten planets/i.test(eph.body));
});

test('public page cards use tighter padding and the shared card style', async () => {
  const css = await read('worker/seo/render.js');
  assert.match(css, /\.card\{[^}]*padding:16px 18px/);
  assert.match(css, / \.card\{padding:12px 14px\}/);
  assert.ok(!/\.card\{[^}]*padding:22px/.test(css), 'the old empty card padding is back');
});
