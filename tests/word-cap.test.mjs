/**
 * Word caps for the server-rendered pages.
 *
 * The public pages were trimmed by hand: 900 words for guides and hubs, 800
 * for the twelve sign pages, 600 for the legal pages. A new paragraph or a
 * longer computed line can push a page past its cap again. This test measures
 * every page the router can render and fails when one goes over.
 *
 * The count is the main content only: headings, prose, table cells and FAQ in
 * the page body, plus the breadcrumb labels that layout() prints above it. The
 * shared header and footer are not counted, because they are not page copy.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { pageFor, htmlPaths, buildSignAt } from '../worker/seo/pages.js';
import { SIGN_KEYS, signPath, siteAt } from '../worker/seo/config.js';

const BASE = 'https://astraea.test';
const site = siteAt(BASE);

/** The caps, stated once. A page is matched to one by its path. */
const CAPS = { guide: 900, sign: 800, legal: 600 };
const LEGAL_PATHS = ['/privacy', '/terms', '/contact'];
const isSign = (path) => new RegExp(`^(${SIGN_KEYS.map(signPath).join('|')})$`).test(path);

function capFor(path) {
  if (LEGAL_PATHS.includes(path)) return CAPS.legal;
  if (isSign(path)) return CAPS.sign;
  return CAPS.guide;
}

const strip = (html) => String(html)
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&[a-z]+;/gi, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const tokenCount = (text) => strip(text).split(' ').filter(Boolean).length;
const mainWords = (page) => tokenCount(page.body)
  + (page.trail || []).reduce((n, crumb) => n + tokenCount(crumb.label), 0);

/** The page the router serves, including the worked example on the calculator. */
function servedPage(path) {
  const url = new URL(BASE + path + (path === '/numerology/life-path-number' ? '?date=1990-06-15' : ''));
  const page = pageFor(path, url, site);
  assert.ok(page, `${path} did not render`);
  return page;
}

/**
 * Dates that stress the sign pages: a grid over eighteen months that includes
 * retrogrades and two-lunation months, plus the last day of every month,
 * where next month's lunations are added.
 */
function signDates() {
  const byDay = new Map();
  const add = (d) => byDay.set(d.toISOString().slice(0, 10), d);
  for (let i = 0; i < 60; i += 1) add(new Date(Date.UTC(2026, 0, 3, 12) + i * 9 * 86400000));
  for (let m = 0; m < 13; m += 1) {
    const last = new Date(Date.UTC(2026, m + 1, 0, 12)).getUTCDate();
    add(new Date(Date.UTC(2026, m, last, 12)));
  }
  return [...byDay.values()];
}

test('every server-rendered page stays inside its word cap', () => {
  const over = [];
  for (const path of htmlPaths()) {
    const count = mainWords(servedPage(path));
    const cap = capFor(path);
    if (count > cap) over.push(`${path}: ${count} words (cap ${cap})`);
  }
  assert.deepEqual(over, [], `pages over their word cap:\n${over.join('\n')}`);
});

test('the sign pages stay inside 800 words on every sampled date', () => {
  const over = [];
  let worst = { count: 0 };
  for (const at of signDates()) {
    const day = at.toISOString().slice(0, 10);
    SIGN_KEYS.forEach((key, index) => {
      const count = mainWords(buildSignAt(key, index, site, at));
      if (count > worst.count) worst = { count, day, key };
      if (count > CAPS.sign) over.push(`${signPath(key)} on ${day}: ${count} words`);
    });
  }
  assert.deepEqual(over, [], `sign pages over ${CAPS.sign} words:\n${over.join('\n')}`);
  assert.ok(worst.count > 0, 'no sign page was measured');
});
