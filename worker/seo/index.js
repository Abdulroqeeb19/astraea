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
 *
 * Every absolute URL comes from `siteOrigin`, so a deployment that sets APP_URL
 * (or simply answers on another host) publishes its own origin, never the one
 * this code was developed on. That is also how a custom domain works without a
 * code change: set APP_URL to the domain, apex or www, and the canonical, the
 * sitemap, robots, the feed and the app shell all move to it.
 */
import { siteOrigin, siteAt, canonicalTwin, BUILD_ORIGIN } from './config.js';
import { machineFiles } from './feeds.js';
import { pageFor } from './pages.js';
import { layout } from './render.js';
import { isAppPath } from '../../src/lib/app-routes.js';

const HTML_CACHE = 'public, max-age=0, s-maxage=600, stale-while-revalidate=86400';
const FILE_CACHE = 'public, max-age=3600, s-maxage=86400';

const html = (body, status = 200, cache = HTML_CACHE) => new Response(body, {
  status,
  headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': cache },
});

/** Paths that belong to the app bundle or to a public file. */
const looksLikeFile = (path) => /\.[a-zA-Z0-9]{2,5}$/.test(path);

function redirect(url, target) {
  const to = new URL(target, url.origin);
  to.search = url.search;
  return new Response(null, {
    status: 301,
    headers: { Location: to.toString(), 'Cache-Control': 'public, max-age=3600' },
  });
}

function notFound(url, site) {
  const body = layout({
    site,
    title: 'Page not found | Cosmoryth',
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
  const site = siteAt(siteOrigin(env, url));

  /* Canonical host: when the deployment names its domain in APP_URL, the other
     name for that same domain is 301'd to it. A host that is not the configured
     domain, such as a preview URL, is served where it is. */
  const twin = canonicalTwin(env, url);
  if (twin) return redirect(url, `${twin}${path}`);

  /* Canonical case: every generated route is lowercase. The redirect stays on
     the host that answered, so a preview URL is not bounced to production just
     because a path was typed with a capital. */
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

  const file = machineFiles(site)[path];
  if (file) {
    return new Response(file.body, {
      headers: {
        'Content-Type': file.type,
        'Cache-Control': path === '/api/openapi.json' ? FILE_CACHE : HTML_CACHE,
      },
    });
  }

  if (path === '/' || path === '/index.html') return null;
  if (looksLikeFile(path)) return null;

  if (path === '/risk-calendar') return redirect(url, '/');
  /* Old app paths move to the section route. */
  if (path === '/synastry') return redirect(url, '/chart/synastry');
  if (path === '/timing') return redirect(url, '/timing/calendar');
  /* App views are answered by the built app shell, not by this router. */
  if (isAppPath(path)) return null;

  const page = pageFor(path, url, site);
  if (page) return html(layout(page));

  /* Only claim the 404 for paths that are not API calls: worker/api.js owns
     those and must answer them with JSON. */
  if (path === '/api' || path.startsWith('/api/')) return null;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  return notFound(url, site);
}

/**
 * The app shell is a static build of index.html and cannot know the domain it
 * will be served from, so its canonical and Open Graph URLs are written against
 * the build origin. Rewrite them to the origin this request arrived on, or to
 * APP_URL when the deployment sets one.
 *
 * Only the exact origin string is replaced, so nothing else in the document is
 * touched, and a deployment that answers on the build origin gets the original
 * body back.
 */
export function rebaseDocument(body, origin) {
  if (!origin || !body || origin === BUILD_ORIGIN) return body;
  return body.split(BUILD_ORIGIN).join(origin);
}
