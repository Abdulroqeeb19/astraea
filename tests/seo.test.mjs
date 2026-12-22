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
import {
  ALLOWED_AGENTS, ROUTES, SIGN_KEYS, signPath, siteOrigin, siteAt, BUILD_ORIGIN,
  canonicalTwin, NAV,
} from '../worker/seo/config.js';
import { NAV_GROUPS } from '../src/ui/header.js';
import { rebaseDocument, serveSeo } from '../worker/seo/index.js';
import { APP_ROUTES, isAppPath } from '../src/lib/app-routes.js';
import { siteFooter } from '../src/lib/site-footer.js';
import { snapshot, solarHouse, stations } from '../worker/seo/sky.js';

const URL_BASE = 'https://astraea.test';
const TEST_SITE = siteAt(URL_BASE);

function render(path) {
  const url = new URL(URL_BASE + path + (path.includes('life-path') ? '?date=1990-06-15' : ''));
  const page = pageFor(path, url, TEST_SITE);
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
    assert.ok(canon[0].includes(`${TEST_SITE.url}${path}"`), `${path} canonical points elsewhere: ${canon[0]}`);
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
    assert.doesNotMatch(html, /<script(?![^>]*application\/ld\+json)(?![^>]*data-seo-theme)[^>]*>/i, `${path} ships a script`);
  }
});

test('no page ships a placeholder, and the legal terms name the real terms', () => {
  for (const path of ALL) {
    const { html } = render(path);
    assert.doesNotMatch(html, /\bCONTACT_EMAIL\b|\[OWNER TO CONFIRM\]|\[[A-Z][A-Z _-]{2,}\]/, `${path} ships a placeholder`);
  }
  const terms = render('/terms').html;
  assert.match(terms, /laws of the Federal Republic of Nigeria/, 'governing law is not stated');
  assert.match(terms, /Oyo State, Nigeria have jurisdiction/, 'jurisdiction is not stated');
  assert.match(terms, /refundable within 14 days of payment/, 'refund window is not stated');
  assert.match(terms, /at least 18 years old/, 'age limit is not stated');
  assert.match(terms, /Oyo State, Nigeria\. The legal business name and business address will be added/, 'the operator statement is missing');
  const contact = render('/contact').html;
  assert.doesNotMatch(contact, /mailto:|CONTACT_EMAIL/, 'the contact page prints an unfinished email link');
  assert.match(contact, /github\.com\/Abdulroqeeb19\/astraea\/issues/, 'the contact page has no working channel');
});

test('app routes reach the app shell, and old app paths move to the new routes', async () => {
  for (const path of Object.values(APP_ROUTES)) {
    const url = new URL(URL_BASE + path);
    assert.equal(await serveSeo(new Request(url), {}, url), null, `${path} should be served by the app shell`);
  }
  const syn = new URL(`${URL_BASE}/synastry`);
  const oldSyn = await serveSeo(new Request(syn), {}, syn);
  assert.equal(oldSyn.status, 301);
  assert.equal(oldSyn.headers.get('location'), `${URL_BASE}/chart/synastry`);
  const tim = new URL(`${URL_BASE}/timing`);
  const oldTim = await serveSeo(new Request(tim), {}, tim);
  assert.equal(oldTim.status, 301);
  assert.equal(oldTim.headers.get('location'), `${URL_BASE}/timing/calendar`);
  const gone = new URL(`${URL_BASE}/no-such-page`);
  assert.equal((await serveSeo(new Request(gone), {}, gone)).status, 404, 'an unknown path is still a 404');
});

test('the public header uses the app section labels and every link has a page', () => {
  const primary = NAV.map((g) => (g.links.length === 1 ? g.links[0][1] : g.label));
  for (const label of NAV_GROUPS.map((g) => g.label)) {
    if (label === 'Journal') continue;
    assert.ok(primary.includes(label), `the public header is missing the ${label} section`);
  }
  assert.ok(!primary.includes('Sky'), 'the old Sky label is gone');
  const pages = new Set(ALL);
  for (const group of NAV) {
    for (const [href] of group.links) assert.ok(pages.has(href), `the public header links to ${href}, which has no page`);
  }
  const { html } = render('/horoscope');
  const nav = html.match(/<nav class="site"[\s\S]*?<\/nav>/)[0];
  for (const label of primary) assert.ok(nav.includes(`>${label}<`), `the header does not show ${label}`);
  assert.match(nav, /<details class="nav-group active">/, 'the active group is marked');
  assert.doesNotMatch(nav, /<details class="nav-group[^"]*" open/, 'no public menu opens by default');
});

test('one footer serves every page, grouped by section label', () => {
  const foot = siteFooter();
  for (const title of ['Everyday', 'Chart', 'Timing', 'Learn', 'Trust']) {
    assert.match(foot, new RegExp(`<h4>${title}</h4>`), `the footer misses the ${title} column`);
  }
  for (const path of ['/astrology', '/horoscope', '/terms']) {
    assert.ok(render(path).html.includes(foot), `${path} does not use the shared footer`);
  }
  const hrefs = [...foot.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  const publicPages = new Set(ALL.map((p) => p.replace(/\/?$/, '') || '/'));
  for (const href of hrefs) {
    if (href === '/') continue;
    assert.ok(publicPages.has(href) || isAppPath(href), `the footer links to ${href}, which has no page`);
  }
  for (const [view, path] of Object.entries(APP_ROUTES)) {
    if (view === 'settings') continue;
    assert.ok(hrefs.includes(path), `the footer misses the ${view} view at ${path}`);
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
  const xml = sitemap(TEST_SITE);
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.equal(new Set(locs).size, locs.length, 'sitemap has duplicate URLs');
  for (const route of ROUTES) assert.ok(locs.includes(`${TEST_SITE.url}${route.path}`), `missing ${route.path}`);
  for (const key of SIGN_KEYS) assert.ok(locs.includes(`${TEST_SITE.url}${signPath(key)}`));
  assert.equal((xml.match(/<lastmod>/g) || []).length, locs.length);
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/);
});

test('robots.txt allows the named crawlers and points at the sitemap', () => {
  const txt = robots(TEST_SITE);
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
  const txt = llmsTxt(TEST_SITE);
  const links = [...txt.matchAll(/\]\((https:\/\/[^)]+)\)/g)].map((m) => m[1]);
  const known = new Set([
    ...ALL.map((p) => `${TEST_SITE.url}${p}`),
    `${TEST_SITE.url}/sitemap.xml`,
    `${TEST_SITE.url}/api/sky/today`,
    `${TEST_SITE.url}/api/openapi.json`,
    `${TEST_SITE.url}/feed.xml`,
    `${TEST_SITE.url}/terms`,
  ]);
  for (const link of links) {
    assert.ok(known.has(link), `llms.txt links to an unknown URL: ${link}`);
  }
});

test('the Atom feed parses structurally and every entry links to a page', () => {
  const xml = atom(TEST_SITE);
  assert.match(xml, /<feed xmlns="http:\/\/www.w3.org\/2005\/Atom">/);
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)];
  assert.equal(entries.length, SIGN_KEYS.length + 3);
  for (const [, body] of entries) {
    const href = body.match(/<link href="([^"]+)"/)[1];
    const path = href.replace(TEST_SITE.url, '');
    assert.ok(ALL.includes(path), `feed links to ${path}`);
  }
});

test('the public sky API is non-personal and matches the ephemeris', () => {
  const sky = skyToday(TEST_SITE);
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
  const spec = openapi(TEST_SITE);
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

test('public URLs follow the deployment origin, with the request host as fallback', () => {
  const custom = siteAt('https://astraea.example');
  const page = pageFor('/horoscope/aries', new URL(`${custom.url}/horoscope/aries`), custom);
  const html = layout(page);

  assert.match(html, /<link rel="canonical" href="https:\/\/astraea\.example\/horoscope\/aries" \/>/);
  assert.match(html, /<meta property="og:url" content="https:\/\/astraea\.example\/horoscope\/aries" \/>/);
  assert.match(html, /"@id":"https:\/\/astraea\.example\/#organization"/);
  assert.match(html, /"@id":"https:\/\/astraea\.example\/horoscope\/aries#article"/);
  assert.doesNotMatch(html, /freebuff\.site/, 'a page on a custom domain must not name the old host');

  const docs = {
    sitemap: sitemap(custom),
    robots: robots(custom),
    llms: llmsTxt(custom),
    atom: atom(custom),
    openapi: JSON.stringify(openapi(custom)),
    sky: JSON.stringify(skyToday(custom)),
  };
  for (const [name, doc] of Object.entries(docs)) {
    assert.ok(doc.includes('https://astraea.example'), `${name} does not use the deployment origin`);
    assert.doesNotMatch(doc, /freebuff\.site/, `${name} names the build host`);
  }
  assert.match(docs.sitemap, /<loc>https:\/\/astraea\.example\/<\/loc>/);
  assert.match(docs.robots, /Sitemap: https:\/\/astraea\.example\/sitemap\.xml/);
  assert.match(docs.atom, /<id>https:\/\/astraea\.example\/feed\.xml<\/id>/);

  /* APP_URL wins and its trailing slash is trimmed. Without it the origin of
     the request is used exactly as it arrived, so a site attached only at
     www.example.com never publishes a canonical for a bare name that may not
     resolve. */
  assert.equal(siteOrigin({ APP_URL: 'https://astraea.example/' }, new URL('http://internal:8787/x')), 'https://astraea.example');
  assert.equal(siteOrigin({}, new URL('https://preview-123.freebuff.site/astrology')), 'https://preview-123.freebuff.site');
  assert.equal(siteOrigin({ APP_URL: '' }, new URL('https://www.astraea.example/')), 'https://www.astraea.example');
  assert.equal(siteOrigin(undefined, null), '');

  /* The app shell rewrite only touches the build origin string. */
  assert.equal(rebaseDocument(`<a href="${BUILD_ORIGIN}/">`, 'https://astraea.example'), '<a href="https://astraea.example/">');
  assert.equal(rebaseDocument('<p>untouched</p>', 'https://astraea.example'), '<p>untouched</p>');
  assert.equal(rebaseDocument(BUILD_ORIGIN, BUILD_ORIGIN), BUILD_ORIGIN);
});

test('a custom domain works on the apex or on its www name', async () => {
  /* A configured origin is normalised: bare host, trailing slash, www, a stray
     path and a scheme-less value all reduce to one clean origin. */
  const configured = (APP_URL) => siteOrigin({ APP_URL }, null);
  assert.equal(configured('example.com'), 'https://example.com');
  assert.equal(configured('www.example.info/'), 'https://www.example.info');
  assert.equal(configured('https://www.example.com/deep/path'), 'https://www.example.com');
  assert.equal(configured('http://localhost:3000'), 'http://localhost:3000');
  assert.equal(configured('ftp://example.com'), '');
  assert.equal(configured(''), '');

  /* Only the twin name of the configured domain is redirected. */
  assert.equal(canonicalTwin({ APP_URL: 'https://example.com' }, new URL('https://www.example.com/astrology')), 'https://example.com');
  assert.equal(canonicalTwin({ APP_URL: 'www.example.info' }, new URL('https://example.info/astrology')), 'https://www.example.info');
  assert.equal(canonicalTwin({ APP_URL: 'https://example.com' }, new URL('https://example.com/astrology')), null);
  assert.equal(canonicalTwin({ APP_URL: 'https://example.com' }, new URL('https://preview-123.agent37.app/astrology')), null);
  assert.equal(canonicalTwin({}, new URL('https://www.example.com/astrology')), null);

  /* Attached at www.example.info, a request on the apex is 301'd to www. */
  const apex = new URL('https://example.info/astrology');
  const toWww = await serveSeo(new Request(apex), { APP_URL: 'https://www.example.info' }, apex);
  assert.equal(toWww.status, 301);
  assert.equal(toWww.headers.get('location'), 'https://www.example.info/astrology');

  /* Attached at example.com, a request on the www name is 301'd to the apex. */
  const www = new URL('https://www.example.com/astrology');
  const toApex = await serveSeo(new Request(www), { APP_URL: 'https://example.com' }, www);
  assert.equal(toApex.status, 301);
  assert.equal(toApex.headers.get('location'), 'https://example.com/astrology');

  /* A host that is not the configured domain is served, not redirected, and its
     canonical names the configured domain. */
  const preview = new URL('https://preview-123.agent37.app/astrology');
  const served = await serveSeo(new Request(preview), { APP_URL: 'https://example.com' }, preview);
  assert.equal(served.status, 200);
  assert.match(await served.text(), /<link rel="canonical" href="https:\/\/example\.com\/astrology" \/>/);

  /* With no APP_URL the host that answered is canonical, www included. */
  const wwwOnly = new URL('https://www.example.com/astrology');
  const fallback = await serveSeo(new Request(wwwOnly), {}, wwwOnly);
  assert.equal(fallback.status, 200);
  assert.match(await fallback.text(), /<link rel="canonical" href="https:\/\/www\.example\.com\/astrology" \/>/);

  /* The sitemap, robots and the feed follow whichever name is configured. */
  const wwwSite = siteAt('https://www.example.info');
  assert.match(sitemap(wwwSite), /<loc>https:\/\/www\.example\.info\/<\/loc>/);
  assert.match(robots(wwwSite), /Sitemap: https:\/\/www\.example\.info\/sitemap\.xml/);
  assert.match(atom(wwwSite), /<id>https:\/\/www\.example\.info\/feed\.xml<\/id>/);
});

test('site graph is consistent between the app shell and the pages', () => {
  const graph = siteGraph(TEST_SITE);
  const org = graph.find((n) => n['@type'] === 'Organization');
  assert.equal(org.url, `${TEST_SITE.url}/`);
  assert.ok(org.sameAs[0].startsWith('https://github.com/'));
  assert.equal(appSchema(TEST_SITE).applicationCategory, 'LifestyleApplication');
  assert.equal(breadcrumbSchema(TEST_SITE, [{ label: 'a', path: '/a' }, { label: 'b' }]).itemListElement.length, 2);
  assert.equal(faqSchema([{ q: 'a', a: 'b' }]).mainEntity[0].acceptedAnswer.text, 'b');
});
