/**
 * The SEO front door.
 *
 * Runs before the assets handler so a crawler gets a complete document instead
 * of the app's loading frame. Returns null for anything it does not own, which
 * is the signal to fall through to the static assets.
 *
 * Three rules hold here:
 *   - one canonical URL per page, with the variants 301'd to it;
 *   - an unknown path is a real 404, not the app shell with a 200;
 *   - nothing user-specific is ever rendered or cached.
 */
import { SITE } from './config.js';
import { MACHINE_PATHS } from './feeds.js';
import { pageFor } from './pages.js';
import { layout, esc } from './render.js';

const HTML_CACHE = 'public, max-age=0, s-maxage=600, stale-while-revalidate=86400';
const FILE_CACHE = 'public, max-age=3600, s-maxage=86400';

const html = (body, status = 200, cache = HTML_CACHE) => new Response(body, {
  status,
  headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': cache },
});

/** Paths that belong to the app bundle or to a public file. */
const looksLikeFile = (path) => /\.[a-zA-Z0-9]{2,5}$/.test(path);

function redirect(url, path) {
  const target = new URL(path, SITE.url);
  target.search = url.search;
  return new Response(null, {
    status: 301,
    headers: { Location: target.toString(), 'Cache-Control': 'public, max-age=3600' },
  });
}

function notFound(url) {
  const body = layout({
    title: 'Page not found | Astraea',
    description: 'That page does not exist. The astrology hub lists every page on the site.',
    path: url.pathname,
    noindex: true,
    body: `
<p class="eyebrow">404</p>
<h1>That page is not here</h1>
<p class="lede">The address may have been mistyped, or a page that used to exist has moved. Nothing was lost: the hub lists everything.</p>
<div class="cta"><a class="btn" href="/astrology">Go to the hub</a><a class="btn ghost" href="/">Open the app</a></div>
<h2>Popular pages</h2>
<ul>
  <li><a href="/natal-chart">Natal chart calculator</a></li>
  <li><a href="/horoscope">Daily horoscope</a></li>
  <li><a href="/ephemeris">Planetary positions today</a></li>
  <li><a href="/ephemeris/retrogrades">Retrograde planets</a></li>
  <li><a href="/numerology/life-path-number">Life path number</a></li>
</ul>
<p class="small muted">If you followed a link from this site, that is a bug worth reporting on the <a href="/contact">contact page</a>.</p>
`,
  });
  return html(body, 404, 'public, max-age=0, s-maxage=60');
}

export async function serveSeo(request, env, url) {
  const path = url.pathname;

  /* Canonical host: the site answers on one name. */
  if (url.hostname.startsWith('www.')) {
    return redirect(url, `${SITE.url.replace('https://www.', 'https://')}${path}`);
  }
  /* Canonical case: every generated route is lowercase. */
  if (path !== path.toLowerCase() && !looksLikeFile(path)) {
    return redirect(url, path.toLowerCase());
  }
  /* Canonical trailing slash: none, except the root. */
  if (path.length > 1 && path.endsWith('/')) {
    return redirect(url, path.replace(/\/+$/, ''));
  }

  /* IndexNow domain verification. The key file must be served from the root and
     its name must be the key itself. It is empty until the owner sets one, so a
     deployment that has not opted in serves nothing here. */
  const indexKey = String(env?.INDEXNOW_KEY || '').trim();
  if (indexKey && path === `/${indexKey}.txt`) {
    return new Response(indexKey, {
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' },
    });
  }

  const machine = MACHINE_PATHS[path];
  if (machine) {
    return new Response(machine.body(), {
      headers: {
        'Content-Type': machine.type,
        'Cache-Control': path === '/api/openapi.json' ? FILE_CACHE : HTML_CACHE,
      },
    });
  }

  if (path === '/' || path === '/index.html') return null;
  if (looksLikeFile(path)) return null;

  const page = pageFor(path, url);
  if (page) return html(layout(page));

  /* Only claim the 404 for paths that are not API calls: worker/api.js owns
     those and must answer them with JSON. */
  if (path === '/api' || path.startsWith('/api/')) return null;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  return notFound(url);
}

/**
 * The footer injected into the app shell at /. The app is a client-rendered
 * single page, so without this a crawler reaching the root would find no links
 * into the site at all. These are ordinary visible links to real pages.
 */
export function appFooterHtml() {
  return `<nav class="seo-footer-links" aria-label="Site">
  <p><a href="/astrology">Astrology</a> | <a href="/natal-chart">Natal chart calculator</a> | <a href="/horoscope">Daily horoscope</a> | <a href="/ephemeris">Planetary positions</a> | <a href="/ephemeris/retrogrades">Retrogrades</a> | <a href="/forecast">Current sky</a> | <a href="/numerology">Numerology</a> | <a href="/daily-digest">Daily email</a></p>
  <p><a href="/about">About</a> | <a href="/methodology">Methodology</a> | <a href="/editorial-policy">Editorial policy</a> | <a href="/privacy">Privacy</a> | <a href="/terms">Terms</a> | <a href="/contact">Contact</a></p>
  <p>Astrology is offered for entertainment and reflection. No medical, financial or predictive guarantees.</p>
</nav>`;
}

/** Exported for the test that checks every page escapes its content. */
export const escapeForTest = esc;
