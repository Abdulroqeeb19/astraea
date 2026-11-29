/**
 * Worker entrypoint. API routes come first; everything else is the built app.
 *
 * Sign in with Freebuff wraps the whole handler once per isolate so the auth
 * routes and the session cookie reach every API call. A deployment that has
 * not had auth provisioned still runs: reads work signed out, and the unlock
 * routes simply report that accounts are not configured.
 */
import { createFreebuffAuth, isSameOriginRequest } from '@freebuff/auth';
import { handleApi } from './api.js';

const apps = new Map();

function plain() {
  return async (request, env) => {
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return handleApi(request, env, url);
    }
    return env.ASSETS.fetch(request);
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
      return runtime.ASSETS.fetch(request);
    }));
  }
  return apps.get(key);
}

export default {
  fetch(request, env) {
    return app(env)(request, env);
  },
};
