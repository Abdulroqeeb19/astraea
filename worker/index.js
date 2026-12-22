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
import { isAppPath } from '../src/lib/app-routes.js';
import { inspect, record } from './threat.js';

/* Inline style attributes are part of the design, so style-src needs
   'unsafe-inline'. Scripts are bundled modules from this origin only, and no
   page needs to talk to a third party. Nothing may frame the app either: the
   owner console is ordinary clicks, and a framed copy would let another site
   put its own buttons over them. */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'sha256-qgQ+cAsgpsHxNwlHi4JECgwl3C0+ZBFmrZZnyDDe1DA=' https://js.paystack.co",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' https://api.paystack.co",
  "frame-src https://js.paystack.co https://checkout.paystack.com",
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
    /* preload asks browsers to keep this list in the built-in HSTS set, so a
       first visit over http is upgraded before it can be read. */
    headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  }
  if ((headers.get('Content-Type') || '').includes('text/html')) {
    /* The challenge page is the one screen that loads a third-party script,
       because Turnstile is the check. Every other page stays first-party. */
    if (headers.get('X-Security-Challenge') === '1') {
      headers.delete('X-Security-Challenge');
      headers.set('Content-Security-Policy', "default-src 'none'; script-src https://challenges.cloudflare.com; style-src 'unsafe-inline'; connect-src https://challenges.cloudflare.com; img-src https://challenges.cloudflare.com data:; frame-src https://challenges.cloudflare.com; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
    } else {
      headers.set('Content-Security-Policy', CSP);
    }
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
  /* App views are served by the same shell, so each one is kept out of search
     results with a header rather than with a second HTML file. The root stays
     indexable. */
  if (isAppPath(url.pathname)) {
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
/* One plain answer for a closed door: no reason, no hint and no evidence for
   the caller to learn from. */
function forbidden(retryAfter) {
  return new Response('Forbidden\n', {
    status: 403,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': String(retryAfter || 3600) },
  });
}

/** A browser on a flagged network is asked for a Turnstile token, not a wall. */
function challenge(env) {
  const site = env.TURNSTILE_SITE_KEY;
  /* Escape the configured key for a double-quoted attribute. */
  const safeSite = (site || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
  const widget = safeSite
    ? `<div class="cf-turnstile" data-sitekey="${safeSite}" data-action="security_challenge"></div>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>`
    : '<p>Enable JavaScript and reload, or use another network.</p>';
  /* The check answers a form post, so Turnstile's hidden field reaches the
     Worker and the gate can verify it. The visitor solves the widget, then
     presses Continue. */
  return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Security check</title>
<body style="font:16px system-ui;max-width:32rem;margin:12vh auto;padding:0 1.2rem;color:#1f2a2e;background:#f4efe6">
<h1 style="font-size:1.3rem">Security check</h1>
<p>This network needs one quick check before the request can continue.</p>
<form method="post" id="check">
${widget}
<button type="submit">Continue</button>
</form>
</body>`, {
    status: 403,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Security-Challenge': '1' },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    /* Cloudflare normally upgrades http before the Worker runs. This keeps the
       promise true on a direct or origin call as well. */
    if (url.protocol === 'http:' && env?.HTTPS_REDIRECT !== '0'
      && !/^(localhost|127\.|\[::1\])/.test(url.hostname)) {
      url.protocol = 'https:';
      return harden(new Response(null, { status: 308, headers: { Location: url.toString() } }), url);
    }

    /* The gate reads the address, the allowlist and the ban table before any
       route spends work on the request. It fails open on its own errors. */
    const info = await inspect(request, env, url);
    if (info.block) {
      const closed = harden(forbidden(info.block.retryAfter), url);
      /* A blocked request is still evidence: it shows the address kept trying.
         The strike is a no-op on a permanent row. */
      const work = record(env, request, url, closed, info);
      if (ctx?.waitUntil) ctx.waitUntil(work); else await work;
      return closed;
    }
    if (info.challenge && request.method !== 'GET' && request.method !== 'HEAD') {
      const check = harden(challenge(env), url);
      const work = record(env, request, url, check, info);
      if (ctx?.waitUntil) ctx.waitUntil(work); else await work;
      return check;
    }

    const response = harden(await route(request, env), url);

    /* Evidence is written after the answer exists, so a slow insert cannot
       delay the visitor and a failed insert cannot change the status. */
    const work = record(env, request, url, response, info);
    if (ctx?.waitUntil) ctx.waitUntil(work);
    else await work;
    return response;
  },
};
