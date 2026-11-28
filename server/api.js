import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { loadEnv } from './env.js';
import { readDb, update, newToken } from './store.js';
import { send } from './mailer.js';
import { confirmEmail, confirmPage, unsubscribePage, invalidPage } from './templates.js';

loadEnv();

const PORT = Number(process.env.PORT || 8787);
const APP_URL = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
const DIST = path.resolve('dist');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/* ----------------------------- helpers ----------------------------- */
const json = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};

const html = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
};

function readBody(req, limit = 16384) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) { reject(new Error('payload too large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 3600000);
  if (list.length >= 8) { hits.set(ip, list); return true; }
  list.push(now);
  hits.set(ip, list);
  return false;
}

function sanitiseProfile(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const date = String(raw.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const lat = Number(raw.lat);
  const lon = Number(raw.lon);
  if (!Number.isFinite(lat) || Math.abs(lat) > 89.9) return null;
  if (!Number.isFinite(lon) || Math.abs(lon) > 180) return null;
  const offset = Number(raw.offset);
  return {
    name: String(raw.name || '').slice(0, 80),
    date,
    time: /^\d{2}:\d{2}$/.test(String(raw.time || '')) ? String(raw.time) : '12:00',
    lat, lon,
    offset: Number.isFinite(offset) ? Math.max(-12, Math.min(14, offset)) : 0,
    timezone: typeof raw.timezone === 'string' ? raw.timezone.slice(0, 64) : '',
    dayTimezone: typeof raw.dayTimezone === 'string' ? raw.dayTimezone.slice(0, 64) : '',
    place: String(raw.place || '').slice(0, 120),
    houseSystem: raw.houseSystem === 'whole' ? 'whole' : 'placidus',
  };
}

/* ---------------------------- subscribers -------------------------- */
async function handleSubscribe(req, res, ip) {
  if (rateLimited(ip)) return json(res, 429, { ok: false, error: 'Too many attempts — try again in an hour.' });

  let body;
  try { body = JSON.parse((await readBody(req)) || '{}'); } catch { return json(res, 400, { ok: false, error: 'Malformed request.' }); }

  const email = String(body.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) return json(res, 400, { ok: false, error: 'That email address does not look right.' });

  const profile = sanitiseProfile(body.profile);
  if (!profile) return json(res, 400, { ok: false, error: 'Cast a chart first — the daily email needs a birth time and place.' });

  const existing = readDb().subscribers.find((s) => s.email === email);
  if (existing && existing.confirmedAt && !existing.unsubscribedAt) {
    return json(res, 200, { ok: true, status: 'already' });
  }

  const token = existing?.token || newToken();
  const confirmToken = newToken();
  update((next) => {
    const row = next.subscribers.find((s) => s.email === email);
    if (row) {
      Object.assign(row, { profile, token, confirmToken, unsubscribedAt: null, updatedAt: new Date().toISOString() });
    } else {
      next.subscribers.push({
        id: newToken().slice(0, 12),
        email, token, confirmToken, profile,
        createdAt: new Date().toISOString(),
        confirmedAt: null, unsubscribedAt: null, lastSent: null,
      });
    }
  });

  const confirmUrl = `${APP_URL}/api/confirm?t=${confirmToken}`;
  const mail = confirmEmail({ confirmUrl, appUrl: APP_URL });
  await send({ to: email, subject: mail.subject, html: mail.html, text: mail.text });
  return json(res, 200, { ok: true, status: 'pending' });
}

function handleConfirm(res, token) {
  if (!token) return html(res, 400, invalidPage(APP_URL));
  const row = readDb().subscribers.find((s) => s.confirmToken === token);
  if (!row) return html(res, 400, invalidPage(APP_URL));
  if (!row.confirmedAt) {
    update((next) => {
      const found = next.subscribers.find((s) => s.confirmToken === token);
      if (found) { found.confirmedAt = new Date().toISOString(); found.unsubscribedAt = null; }
    });
  }
  return html(res, 200, confirmPage(APP_URL));
}

function handleUnsubscribe(res, token) {
  if (!token) return html(res, 400, invalidPage(APP_URL));
  const row = readDb().subscribers.find((s) => s.token === token);
  if (!row) return html(res, 400, invalidPage(APP_URL));
  update((next) => {
    const found = next.subscribers.find((s) => s.token === token);
    if (found) found.unsubscribedAt = new Date().toISOString();
  });
  return html(res, 200, unsubscribePage(APP_URL));
}

/* ------------------------------ static ----------------------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function serveStatic(res, pathname) {
  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  let file = path.join(DIST, rel);
  if (!file.startsWith(DIST)) return false;
  try {
    if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    const body = fs.readFileSync(file);
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
    });
    res.end(body);
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------- server ---------------------------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const ip = req.headers['cf-connecting-ip'] || req.socket.remoteAddress || 'unknown';

  try {
    if (url.pathname === '/api/health') return json(res, 200, { ok: true });

    if (url.pathname === '/api/subscribe') {
      if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Use POST.' });
      return await handleSubscribe(req, res, ip);
    }

    if (url.pathname === '/api/confirm') return handleConfirm(res, url.searchParams.get('t'));
    if (url.pathname === '/api/unsubscribe') return handleUnsubscribe(res, url.searchParams.get('t'));

    if (url.pathname.startsWith('/api/')) return json(res, 404, { ok: false, error: 'Unknown endpoint.' });

    if (serveStatic(res, url.pathname)) return;
    // SPA fallback
    if (serveStatic(res, '/index.html')) return;
    return json(res, 404, { ok: false, error: 'Not found. Run `npm run build` first.' });
  } catch (err) {
    console.error('request failed', url.pathname, err.message);
    if (!res.headersSent) json(res, 500, { ok: false, error: 'Server error.' });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`astraea digest service on http://127.0.0.1:${PORT}`);
  console.log(`app ${APP_URL} · mail ${process.env.RESEND_API_KEY ? 'Resend' : 'outbox (no RESEND_API_KEY)'}`);
});
