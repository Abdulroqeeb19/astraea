/**
 * The public pages are the part of the site a crawler sees first, and the part
 * nobody clicks through before deploying. These tests hold the contract:
 * one h1, a canonical, a unique title and description inside the limits, valid
 * JSON-LD, no invented values, and every listed URL actually rendering.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { pageFor, htmlPaths } from '../worker/seo/pages.js';
import { layout, siteGraph, appSchema, breadcrumbSchema, faqSchema } from '../worker/seo/render.js';
import { sitemap, robots, llmsTxt, atom, skyToday, openapi } from '../worker/seo/feeds.js';
import { ALLOWED_AGENTS, ROUTES, SIGN_KEYS, signPath, SITE } from '../worker/seo/config.js';
import { snapshot, solarHouse, stations } from '../worker/seo/sky.js';

const URL_BASE = 'https://astraea.test';

function render(path) {
  const url = new URL(URL_BASE + path + (path.includes('life-path') ? '?date=1990-06-15' : ''));
  const page = pageFor(path, url);
  assert.ok(page, `${path} did not render`);
  return { page, html: layout(page) };
}

const ALL = htmlPaths();

test('every advertised path renders one complete document', () => {
  for (const path of ALL) {
    const { html } = render(path);
    assert.match(html, /^<!doctype html>/i, path);
    assert.match(html, /<\/html>\s*$/, path);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `${path} must have exactly one h1`);
    assert.equal((html.match(/<main[\s>]/g) || []).length, 1, `${path} must have one main landmark`);
    assert.match(html, /<header class="site"/, path);
    assert.match(html, /<footer class="site"/, path);
    assert.match(html, /<nav class="site"/, path);
  }
});

test('titles and descriptions are unique and inside the limits', () => {
  const titles = new Map();
  const descs = new Map();
  for (const path of ALL) {
    const { page } = render(path);
    assert.ok(page.title.length <= 60, `${path} title is ${page.title.length}`);
    assert.ok(page.description.length <= 155, `${path} description is ${page.description.length}`);
    assert.ok(!titles.has(page.title), `${path} repeats the title of ${titles.get(page.title)}`);
    assert.ok(!descs.has(page.description), `${path} repeats a description`);
    titles.set(page.title, path);
    descs.set(page.description, path);
  }
});

test('every page declares one canonical equal to its own path', () => {
  for (const path of ALL) {
    const { html } = render(path);
    const canon = html.match(/<link rel="canonical" href="([^"]+)"/g) || [];
    assert.equal(canon.length, 1, path);
    assert.ok(canon[0].includes(`${SITE.url}${path}"`), `${path} canonical points elsewhere: ${canon[0]}`);
  }
});

test('structured data parses as JSON and carries the expected types', () => {
  for (const path of ALL) {
    const { html } = render(path);
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    assert.equal(blocks.length, 1, `${path} should have one JSON-LD block`);
    const graph = JSON.parse(blocks[0][1])['@graph'];
    const types = graph.map((n) => n['@type']);
    assert.ok(types.includes('Organization'), `${path} is missing Organization`);
    assert.ok(types.includes('WebSite'), `${path} is missing WebSite`);
    if (path !== '/astrology') {
      assert.ok(types.includes('BreadcrumbList'), `${path} is missing BreadcrumbList`);
      const crumb = graph.find((n) => n['@type'] === 'BreadcrumbList');
      assert.ok(crumb.itemListElement.length >= 2, `${path} breadcrumb has one step`);
      crumb.itemListElement.forEach((item, i) => assert.equal(item.position, i + 1));
    }
  }
});

test('tool and guide pages carry the schema their type needs', () => {
  for (const path of ['/astrology', '/natal-chart']) {
    const { html } = render(path);
    assert.match(html, /"@type":"WebApplication"/, path);
    assert.match(html, /"applicationCategory":"LifestyleApplication"/, path);
  }
  const guide = render('/natal-chart/how-to-read-your-birth-chart').html;
  assert.match(guide, /"@type":"Article"/);
  assert.match(guide, /"datePublished":"\d{4}-\d{2}-\d{2}"/);
  assert.match(guide, /"dateModified":"\d{4}-\d{2}-\d{2}"/);

  const eph = render('/ephemeris').html;
  assert.match(eph, /"@type":"Dataset"/);
  assert.match(eph, /"variableMeasured"/);

  for (const path of ['/astrology', '/natal-chart', '/horoscope', '/ephemeris', '/ephemeris/retrogrades', '/forecast', '/numerology', '/numerology/life-path-number', '/daily-digest']) {
    assert.match(render(path).html, /"@type":"FAQPage"/, `${path} should carry FAQPage`);
  }
});

test('no page leaks an unescaped value or an unresolved placeholder', () => {
  for (const path of ALL) {
    const { html } = render(path);
    assert.doesNotMatch(html, /undefined|NaN|\[object Object\]/, path);
    assert.doesNotMatch(html, /<script(?![^>]*application\/ld\+json)[^>]*>/i, `${path} ships a script`);
  }
});

test('copy follows the house style: no em dash, no curly quotes, no emoji', () => {
  for (const path of ALL) {
    const { html } = render(path);
    assert.doesNotMatch(html, /[\u2014\u201c\u201d]/, path);
    /* Astrological glyphs (U+2609, the zodiac block, the aspect shapes) are part
       of the product and are kept. True emoji are not. */
    assert.doesNotMatch(html, /[\u{1F000}-\u{1FAFF}]/u, `${path} contains an emoji`);
  }
});

test('horoscope pages differ per sign because the houses differ', () => {
  const bodies = new Set();
  for (const key of SIGN_KEYS) {
    const { html } = render(signPath(key));
    const table = html.match(/<tbody>([\s\S]*?)<\/tbody>/)[1];
    bodies.add(table.replace(/\s+/g, ' '));
  }
  assert.equal(bodies.size, SIGN_KEYS.length, 'two signs produced an identical house table');
});

test('horoscope pages report the computed sky, not a hardcoded one', () => {
  const sky = snapshot();
  const { html } = render('/horoscope/aries');
  const moonHouse = solarHouse(sky.pos.Moon.lon, 0);
  assert.match(html, new RegExp(`your ${moonHouse}(st|nd|rd|th) house`));
  assert.ok(html.includes(sky.phaseName.toLowerCase()));
});

test('the life path calculator shows its arithmetic and matches the app rule', () => {
  const { html } = render('/numerology/life-path-number');
  // 15 June 1990: 6 + 1 + 5 + 1 + 9 + 9 + 0 = 31, then 4.
  assert.match(html, /sum to 31, reduced to 4/);
  const bad = layout(pageFor('/numerology/life-path-number', new URL(`${URL_BASE}/numerology/life-path-number?date=1990-02-31`)));
  assert.match(bad, /did not parse|between 1000 and 2999/);
});

test('the natal chart page renders a real worked example', () => {
  const { html } = render('/natal-chart');
  assert.match(html, /Alex Rivera/);
  assert.match(html, /Ascendant/);
  assert.match(html, /tropical/);
  // The sample is a real chart, so it has twelve house placements, not a placeholder.
  assert.ok((html.match(/<tr>/g) || []).length >= 10);
});

test('sitemap lists every route once, with a lastmod on each', () => {
  const xml = sitemap();
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.equal(new Set(locs).size, locs.length, 'sitemap has duplicate URLs');
  for (const route of ROUTES) assert.ok(locs.includes(`${SITE.url}${route.path}`), `missing ${route.path}`);
  for (const key of SIGN_KEYS) assert.ok(locs.includes(`${SITE.url}${signPath(key)}`));
  assert.equal((xml.match(/<lastmod>/g) || []).length, locs.length);
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/);
});

test('robots.txt allows the named crawlers and points at the sitemap', () => {
  const txt = robots();
  for (const { agent } of ALLOWED_AGENTS) {
    assert.match(txt, new RegExp(`User-agent: ${agent}\\nAllow: /`), `${agent} is not allowed`);
  }
  for (const agent of ['Googlebot', 'Bingbot', 'OAI-SearchBot', 'GPTBot', 'PerplexityBot', 'ClaudeBot', 'Google-Extended']) {
    assert.ok(txt.includes(`User-agent: ${agent}`), `${agent} missing from config`);
  }
  assert.match(txt, /Sitemap: https:\/\/[^\n]+\/sitemap\.xml/);
  assert.match(txt, /User-agent: \*\nAllow: \/api\/sky/);
  assert.match(txt, /Disallow: \/api\//);
});

test('llms.txt points at real pages only', () => {
  const txt = llmsTxt();
  const links = [...txt.matchAll(/\]\((https:\/\/[^)]+)\)/g)].map((m) => m[1]);
  const known = new Set([
    ...ALL.map((p) => `${SITE.url}${p}`),
    `${SITE.url}/sitemap.xml`,
    `${SITE.url}/api/sky/today`,
    `${SITE.url}/api/openapi.json`,
    `${SITE.url}/feed.xml`,
    `${SITE.url}/terms`,
  ]);
  for (const link of links) {
    assert.ok(known.has(link), `llms.txt links to an unknown URL: ${link}`);
  }
});

test('the Atom feed parses structurally and every entry links to a page', () => {
  const xml = atom();
  assert.match(xml, /<feed xmlns="http:\/\/www.w3.org\/2005\/Atom">/);
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)];
  assert.equal(entries.length, SIGN_KEYS.length + 3);
  for (const [, body] of entries) {
    const href = body.match(/<link href="([^"]+)"/)[1];
    const path = href.replace(SITE.url, '');
    assert.ok(ALL.includes(path), `feed links to ${path}`);
  }
});

test('the public sky API is non-personal and matches the ephemeris', () => {
  const sky = skyToday();
  assert.equal(sky.bodies.length, 10);
  assert.equal(sky.zodiac, 'tropical');
  for (const body of sky.bodies) {
    assert.ok(body.longitude >= 0 && body.longitude < 360, body.body);
    assert.equal(body.retrograde, body.speed < 0 && !['Sun', 'Moon'].includes(body.body));
    assert.ok(typeof body.sign === 'string' && body.sign.length > 2);
  }
  const json = JSON.stringify(sky);
  assert.doesNotMatch(json, /birth|birthdate|latitude|longitude_of_birth|profile|email/i);
});

test('the OpenAPI description covers the public routes', () => {
  const spec = openapi();
  assert.equal(spec.openapi, '3.1.0');
  assert.ok(spec.paths['/api/sky/today'].get);
  assert.ok(spec.components.schemas.Sky);
  assert.ok(spec.components.schemas.Body.properties.retrograde);
});

test('station dates are ordered and never in the past', () => {
  const now = new Date();
  const from = new Date(`${snapshot(now).day}T00:00:00Z`);
  const list = stations(from, 60);
  for (const s of list) assert.ok(s.at.getTime() >= from.getTime(), `${s.body} station is in the past`);
  for (let i = 1; i < list.length; i += 1) assert.ok(list[i].at >= list[i - 1].at, 'stations are out of order');
});

test('site graph is consistent between the app shell and the pages', () => {
  const graph = siteGraph();
  const org = graph.find((n) => n['@type'] === 'Organization');
  assert.equal(org.url, `${SITE.url}/`);
  assert.ok(org.sameAs[0].startsWith('https://github.com/'));
  assert.equal(appSchema().applicationCategory, 'LifestyleApplication');
  assert.equal(breadcrumbSchema([{ label: 'a', path: '/a' }, { label: 'b' }]).itemListElement.length, 2);
  assert.equal(faqSchema([{ q: 'a', a: 'b' }]).mainEntity[0].acceptedAnswer.text, 'b');
});
