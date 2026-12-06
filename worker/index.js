/**
 * Worker entrypoint. API routes come first; everything else is the built app.
 *
 * Sign in with Freebuff wraps the whole handler once per isolate so the auth
 * routes and the session cookie reach every API call. A deployment that has
 * not had auth provisioned still runs: reads work signed out, and the unlock
 * routes simply report that accounts are not configured.
 *
 * Every response leaves through harden(): API answers and static assets get
 * the security headers, and HTML also gets a Content-Security-Policy.
 */
import { createFreebuffAuth, isSameOriginRequest } from '@freebuff/auth';
import { handleApi } from './api.js';
import { serveSeo, rebaseDocument } from './seo/index.js';
import { siteOrigin } from './seo/config.js';

const apps = new Map();

/* Inline style attributes are part of the design, so style-src needs
   'unsafe-inline'. Scripts are bundled modules from this origin only, and no
   page needs to talk to a third party. Nothing may frame the app either: the
   owner console is ordinary clicks, and a framed copy would let another site
   put its own buttons over them. */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "media-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

function harden(response, url) {
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (url.protocol === 'https:') {
    headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  if ((headers.get('Content-Type') || '').includes('text/html')) {
    headers.set('Content-Security-Policy', CSP);
    /* The CSP rule is the modern one; this is the older answer for a browser
       that reads only X-Frame-Options. */
    headers.set('X-Frame-Options', 'DENY');
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Static assets, with one correction: the app shell is built with the origin it
 * was built for, and a deployment on a custom domain must not publish that
 * origin in its canonical or Open Graph tags. The replacement is limited to the
 * exact build origin string, and only HTML is read.
 */
async function assets(request, env, url) {
  const response = await env.ASSETS.fetch(request);
  const type = response.headers.get('content-type') || '';
  if (!type.includes('text/html') || request.method === 'HEAD') return response;

  const origin = siteOrigin(env, url);
  /* The body is read either way, so the answer is rebuilt from the text even
     when nothing was replaced: returning the original response now would hand
     on a consumed stream. */
  const rebased = rebaseDocument(await response.text(), origin);
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  return new Response(rebased, { status: response.status, statusText: response.statusText, headers });
}

function plain() {
  return async (request, env) => {
    const url = new URL(request.url);
    /* The SEO router owns the public pages, the machine-readable files and the
       canonical redirects. It answers null for anything it does not own, and
       for every /api path except the public OpenAPI description. */
    const seo = await serveSeo(request, env, url);
    if (seo) return seo;
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return handleApi(request, env, url);
    }
    return assets(request, env, url);
  };
}

function app(env) {
  if (!env.FREEBUFF_CLIENT_ID || !env.APP_ORIGIN) return plain();

  const key = `${env.FREEBUFF_CLIENT_ID}|${env.APP_ORIGIN}|${env.FREEBUFF_ISSUER || ''}`;
  if (!apps.has(key)) {
    const auth = createFreebuffAuth({
      clientId: env.FREEBUFF_CLIENT_ID,
      issuer: env.FREEBUFF_ISSUER,
      baseUrl: env.APP_ORIGIN,
    });
    apps.set(key, auth.wrap(async (request, runtime) => {
      const url = new URL(request.url);
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        return handleApi(request, runtime, url, {
          user: () => auth.getUser(request),
          sameOrigin: (req) => isSameOriginRequest(req, runtime.APP_ORIGIN),
        });
      }
      const seo = await serveSeo(request, runtime, url);
      if (seo) return seo;
      return assets(request, runtime, url);
    }));
  }
  return apps.get(key);
}

/* No scheduled() handler: this deployment has no cron trigger. The daily
   digest is driven by the hourly GitHub Action in .github/workflows/digest.yml,
   which calls /api/digest with the deployment's DIGEST_TOKEN. */
export default {
  async fetch(request, env) {
    const response = await app(env)(request, env);
    return harden(response, new URL(request.url));
  },
};
