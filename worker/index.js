/**
 * Worker entrypoint. Account routes and the API come first; everything else is
 * the built app.
 *
 * Accounts are owned by this deployment (see accounts.js): email and password,
 * with a mailed code to confirm the address. Nothing redirects to another site
 * to sign in. A deployment without AUTH_SECRET still runs: reads work signed
 * out, and the account pages say that signing in is closed.
 *
 * Every response leaves through harden(): API answers and static assets get
 * the security headers, and HTML also gets a Content-Security-Policy.
 */
import { handleAuth, getUser, sameOriginRequest } from './accounts.js';
import { handleApi } from './api.js';
import { serveSeo, rebaseDocument } from './seo/index.js';
import { siteOrigin } from './seo/config.js';

/* Inline style attributes are part of the design, so style-src needs
   'unsafe-inline'. Scripts are bundled modules from this origin only, and no
   page needs to talk to a third party. Nothing may frame the app either: the
   owner console is ordinary clicks, and a framed copy would let another site
   put its own buttons over them. */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'sha256-rn3GI8c7Z8DDHW3UKrqgPLWLO9kUoQA/J9EIHzmn6Xo='",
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
  /* The settings view is served by the app shell, so it is kept out of search
     results with a header rather than a second HTML file. */
  if (url.pathname.replace(/\/+$/, '') === '/settings') {
    headers.set('X-Robots-Tag', 'noindex, nofollow');
  }
  return new Response(rebased, { status: response.status, statusText: response.statusText, headers });
}

async function route(request, env) {
  const url = new URL(request.url);

  const account = await handleAuth(request, env, url);
  if (account) return account;

  /* The SEO router owns the public pages, the machine-readable files and the
     canonical redirects. It answers null for anything it does not own, and
     for every /api path except the public OpenAPI description. */
  const seo = await serveSeo(request, env, url);
  if (seo) return seo;

  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    return handleApi(request, env, url, {
      user: () => getUser(request, env),
      sameOrigin: (req) => sameOriginRequest(req, env),
    });
  }
  return assets(request, env, url);
}

/* No scheduled() handler: this deployment has no cron trigger. The daily
   digest is driven by the hourly GitHub Action in .github/workflows/digest.yml,
   which calls /api/digest with the deployment's DIGEST_TOKEN. */
export default {
  async fetch(request, env) {
    const response = await route(request, env);
    return harden(response, new URL(request.url));
  },
};
