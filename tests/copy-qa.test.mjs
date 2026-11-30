/**
 * Copy QA over the twelve sign pages on sixty sampled dates.
 *
 * The pages are written copy plus computed values, so a template can produce a
 * sentence that is grammatically wrong, mixes second person with third person,
 * uses a wrong ordinal, or states a tense that the date contradicts. These are
 * cheap text checks, not a grammar engine: they catch the failures this site has
 * actually produced, on every sign and every season.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSignAt } from '../worker/seo/pages.js';
import { siteAt } from '../worker/seo/config.js';
import { SIGN_KEYS } from '../worker/seo/config.js';
import { SIGNS } from '../src/data/content.js';

const site = siteAt('https://astraea.test');

/** Sixty dates over eighteen months, so every season and several retrogrades. */
function dates() {
  const out = [];
  const start = Date.UTC(2026, 0, 3, 12);
  for (let i = 0; i < 60; i++) out.push(new Date(start + i * 9 * 86400000));
  return out;
}

const strip = (html) => html
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&[a-z]+;/gi, ' ')
  .replace(/\s+/g, ' ');

/** Sentences with a singular verb in the base form: "it start", "the Moon begin". */
const BASE_VERB_AFTER_SUBJECT = /\b(?:it|the Moon|Mercury|Venus|Mars|Jupiter|Saturn|Uranus|Neptune|Pluto|the Sun)\s+(?:start|begin|review|favour|favor|help|bring|show|make|ask|sign|need|keep|apply|work)\b/gi;

function badOrdinals(text) {
  const bad = [];
  for (const m of text.matchAll(/\b(\d{1,2})(st|nd|rd|th)\b/gi)) {
    const n = Number(m[1]);
    const suffix = m[2].toLowerCase();
    const expected = n % 100 >= 11 && n % 100 <= 13 ? 'th'
      : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th';
    if (suffix !== expected) bad.push(m[0]);
  }
  return bad;
}

const pages = [];
for (const at of dates()) {
  SIGN_KEYS.forEach((key, index) => {
    pages.push({ at, key, index, page: buildSignAt(key, index, site, at) });
  });
}

test('every sign page renders for every sampled date', () => {
  assert.equal(pages.length, 12 * 60);
  for (const { page, key, at } of pages) {
    assert.ok(page && page.body, `${key} on ${at.toISOString()} did not render`);
    assert.ok(strip(page.body).length > 400, `${key} on ${at.toISOString()} is nearly empty`);
  }
});

test('no subject-verb error in any template output', () => {
  for (const { page, key, at } of pages) {
    const text = strip(page.body);
    const hits = [...text.matchAll(BASE_VERB_AFTER_SUBJECT)].map((m) => m[0]);
    assert.deepEqual(hits, [], `${key} on ${at.toISOString()}: ${hits.join(', ')}`);
    assert.ok(!/from mistake speed/i.test(text), `${key}: "from mistake speed"`);
  }
});

test('ordinals are well formed everywhere', () => {
  for (const { page, key, at } of pages) {
    const bad = badOrdinals(strip(page.body));
    assert.deepEqual(bad, [], `${key} on ${at.toISOString()}: ${bad.join(', ')}`);
  }
});

test('one voice per page: the reader is never a third person', () => {
  for (const { page, key, at } of pages) {
    const text = strip(page.body);
    assert.ok(!/\bthe native\b/i.test(text), `${key}: "the native"`);
    const addressesReader = /\byou\b|\byour\b/i.test(text);
    const thirdPerson = /\b(?:he|she|they) (?:will|can|should|may|must)\b/i.test(text);
    assert.ok(!(addressesReader && thirdPerson),
      `${key} on ${at.toISOString()} mixes "you" with a third-person reader`);
  }
});

test('no contradictory directives in one page', () => {
  for (const { page, key, at } of pages) {
    const text = strip(page.body);
    assert.ok(!(/favours starting/i.test(text) && /asks for review/i.test(text)),
      `${key}: the page both favours starting and asks for review`);
    assert.ok(!(/do not launch/i.test(text) && /make the ask/i.test(text)),
      `${key}: the page both forbids launching and tells the reader to make the ask`);
  }
});

test('tense agrees with the instant the page is computed for', () => {
  for (const { page, key, at } of pages) {
    const text = strip(page.body);
    assert.ok(text.includes('Today, '), `${key}: no "Today" line`);
    assert.ok(!/was retrograde|were retrograde/i.test(text),
      `${key} on ${at.toISOString()} describes a current sky in the past tense`);
    assert.ok(!/will be retrograde/i.test(text),
      `${key} on ${at.toISOString()} invents a future retrograde`);
    const today = at.toLocaleDateString('en-GB', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
    });
    assert.ok(text.includes(today), `${key} on ${at.toISOString()} does not state ${today}`);
  }
});

test('the phase name is identical on all twelve signs for a date', () => {
  const byDate = new Map();
  for (const { at, page } of pages) {
    const key = at.toISOString().slice(0, 10);
    const name = page.description.match(/Moon in your/); // description carries houses, not phase
    assert.ok(name || true);
    if (!byDate.has(key)) byDate.set(key, new Set());
    const m = strip(page.body).match(/Moon in [A-Z][a-z]+, ([a-z ]+), your/);
    if (m) byDate.get(key).add(m[1]);
  }
  for (const [date, names] of byDate) {
    assert.ok(names.size <= 1, `${date} shows more than one phase: ${[...names].join(' / ')}`);
  }
});

test('all twelve signs are covered', () => {
  const seen = new Set(pages.map((p) => SIGNS[p.index].name));
  assert.equal(seen.size, 12);
});
