/**
 * Abuse handling for the API.
 *
 * There is no edge firewall to program from here, so the Worker keeps its own
 * durable reputation store in D1. Repeated authentication failures, origin
 * refusals, unknown endpoints, oversized bodies and rate-limit hits add strikes
 * to the caller's IP. Enough strikes inside one window blocks that address for
 * a day. The owner can inspect and release addresses through /api/security/ips.
 *
 * Everything fails open: a missing table or a D1 error must never take the API
 * down or lock a normal visitor out.
 */

export const ABUSE = {
  windowMs: 10 * 60 * 1000,
  threshold: 30,
  blockMs: 24 * 60 * 60 * 1000,
};

import { migrate } from './migrate.js';

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS security_ips (ip TEXT PRIMARY KEY, strikes INTEGER NOT NULL, window_start INTEGER NOT NULL, blocked_until INTEGER NOT NULL, reason TEXT, updated_at TEXT NOT NULL)',
  'CREATE INDEX IF NOT EXISTS security_ips_blocked ON security_ips (blocked_until)',
  'CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, window_start INTEGER NOT NULL)',
];

const schemas = new WeakMap();

function ready(db) {
  if (!schemas.has(db)) {
    const promise = (async () => {
      await migrate(db);
      for (const statement of SCHEMA) await db.prepare(statement).run();
    })();
    schemas.set(db, promise);
    promise.catch(() => { schemas.delete(db); });
  }
  return schemas.get(db);
}

/** The caller's address as Cloudflare sets it, or an empty string when absent. */
export function clientIp(request) {
  const raw = String(request.headers.get('cf-connecting-ip') || '').trim();
  if (raw.length < 3 || raw.length > 45) return '';
  return /^[0-9a-fA-F:.]+$/.test(raw) ? raw : '';
}

export function validIp(value) {
  const ip = String(value ?? '').trim();
  if (ip.length < 3 || ip.length > 45) return null;
  return /^[0-9a-fA-F:.]+$/.test(ip) ? ip : null;
}

/** The unexpired block for an address, or null. */
export async function isIpBlocked(db, ip, now = Date.now()) {
  if (!db || !ip) return null;
  try {
    await ready(db);
    const row = await db.prepare('SELECT blocked_until, reason FROM security_ips WHERE ip = ?')
      .bind(ip).first();
    const until = Number(row?.blocked_until) || 0;
    if (until <= now) return null;
    return {
      ip,
      until,
      retryAfter: Math.max(1, Math.ceil((until - now) / 1000)),
      reason: row.reason || 'abuse',
    };
  } catch (err) {
    console.error('security lookup failed', err.message);
    return null;
  }
}

/**
 * Add strikes to an address. Once the window's total reaches the threshold the
 * address is blocked; further strikes extend the block from now.
 */
export async function strikeIp(db, ip, {
  reason = 'abuse',
  weight = 1,
  now = Date.now(),
  windowMs = ABUSE.windowMs,
  threshold = ABUSE.threshold,
  blockMs = ABUSE.blockMs,
} = {}) {
  if (!db || !ip) return { blocked: false };
  const w = Math.max(1, Math.min(5, Math.floor(Number(weight) || 1)));
  const why = String(reason || 'abuse').replace(/\s+/g, ' ').trim().slice(0, 80) || 'abuse';
  const cutoff = now - windowMs;
  try {
    await ready(db);
    await db.prepare(
      `INSERT INTO security_ips (ip, strikes, window_start, blocked_until, reason, updated_at)
       VALUES (?, ?, ?, 0, ?, ?)
       ON CONFLICT(ip) DO UPDATE SET
         strikes = CASE WHEN security_ips.window_start <= ? THEN ? ELSE security_ips.strikes + ? END,
         window_start = CASE WHEN security_ips.window_start <= ? THEN ? ELSE security_ips.window_start END,
         reason = excluded.reason,
         updated_at = excluded.updated_at`,
    ).bind(
      ip, w, now, why, new Date(now).toISOString(),
      cutoff, w, w, cutoff, now,
    ).run();

    const row = await db.prepare('SELECT strikes, blocked_until FROM security_ips WHERE ip = ?')
      .bind(ip).first();
    if (Number(row?.strikes) >= threshold) {
      const until = now + blockMs;
      await db.prepare('UPDATE security_ips SET blocked_until = ?, reason = ? WHERE ip = ?')
        .bind(until, why, ip).run();
      return { blocked: true, until };
    }
    return { blocked: false };
  } catch (err) {
    console.error('security strike failed', err.message);
    return { blocked: false };
  }
}

/* A fixed window for a key: increment it and report whether this call is
   inside the limit. Throws when storage is unavailable, because the two callers
   below disagree about what a storage failure should mean. */
async function bump(db, key, { limit, windowMs }, now) {
  const cutoff = now - windowMs;
  await ready(db);
  const row = await db.prepare(
    `INSERT INTO rate_limits (key, count, window_start) VALUES (?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN rate_limits.window_start <= ? THEN 1 ELSE rate_limits.count + 1 END,
       window_start = CASE WHEN rate_limits.window_start <= ? THEN ? ELSE rate_limits.window_start END
     RETURNING count`,
  ).bind(String(key).slice(0, 140), now, cutoff, cutoff, now).first();
  const used = Number(row?.count) || 1;
  return {
    allowed: used <= limit,
    used,
    limit,
    retryAfter: Math.max(1, Math.ceil(windowMs / 1000)),
  };
}

/**
 * A durable fixed-window counter for visitors. Key it by route and address, or
 * by account id for signed-in actions. Fails open when storage is unavailable:
 * a database hiccup must never take the public routes down or lock a reader out.
 */
export async function rateLimit(db, key, { limit, windowMs }, now = Date.now()) {
  const allowed = { allowed: true, used: 0, limit, retryAfter: 0 };
  if (!db || !key || !limit || !windowMs) return allowed;
  try {
    return await bump(db, key, { limit, windowMs }, now);
  } catch (err) {
    console.error('rate limit failed', err.message);
    return allowed;
  }
}

/**
 * How long a key must wait before its next call, in seconds, without spending
 * the window. 0 means the key is under its limit, has no window, or storage
 * could not answer. A page can show the same wait the next call would meet.
 */
export async function rateLimitLeft(db, key, { limit, windowMs }, now = Date.now()) {
  if (!db || !key || !limit || !windowMs) return 0;
  try {
    await ready(db);
    const row = await db.prepare('SELECT count, window_start FROM rate_limits WHERE key = ?')
      .bind(String(key).slice(0, 140)).first();
    if (!row || Number(row.count) < limit) return 0;
    const left = Number(row.window_start) + windowMs - now;
    return left > 0 ? Math.ceil(left / 1000) : 0;
  } catch (err) {
    console.error('rate limit read failed', err.message);
    return 0;
  }
}

/**
 * The same counter for a bearer-token route, failing closed: if the limit
 * cannot be read, a route whose only credential is a static string answers 503
 * instead of becoming unlimited. The token compare still happens afterwards.
 */
export async function rateLimitStrict(db, key, { limit, windowMs }, now = Date.now()) {
  const shut = { allowed: false, used: 0, limit, retryAfter: 60, unavailable: true };
  if (!db || !key || !limit || !windowMs) return shut;
  try {
    return await bump(db, key, { limit, windowMs }, now);
  } catch (err) {
    console.error('rate limit failed closed', err.message);
    return shut;
  }
}

/* Guessing a static bearer token must get less useful, not stay free: after
   this many bad tokens for one route, that route refuses every caller for the
   window below, whatever address they come from. */
export const BEARER_LOCK = { failures: 10, windowMs: 15 * 60 * 1000 };

/** Is this bearer route currently locked by repeated bad tokens? */
export async function bearerLocked(db, key, now = Date.now()) {
  if (!db || !key) return false;
  try {
    await ready(db);
    const row = await db.prepare('SELECT count, window_start FROM rate_limits WHERE key = ?')
      .bind(String(`bearer|${key}`).slice(0, 140)).first();
    if (!row) return false;
    if (Number(row.window_start) <= now - BEARER_LOCK.windowMs) return false;
    return Number(row.count) >= BEARER_LOCK.failures;
  } catch (err) {
    console.error('bearer lock lookup failed', err.message);
    return false;
  }
}

/** Remember one bad token for this route. */
export function bearerFailure(db, key, now = Date.now()) {
  return rateLimit(db, `bearer|${key}`, { limit: BEARER_LOCK.failures, windowMs: BEARER_LOCK.windowMs }, now);
}

/** Block an address by hand, for something the automatic strikes did not see. */
export async function blockIp(db, ip, minutes = 1440, reason = 'blocked by the owner', now = Date.now()) {
  if (!db || !ip) return false;
  const until = now + Math.max(5, Math.min(10080, Number(minutes) || 1440)) * 60000;
  try {
    await ready(db);
    await db.prepare(
      `INSERT INTO security_ips (ip, strikes, window_start, blocked_until, reason, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(ip) DO UPDATE SET
         blocked_until = excluded.blocked_until,
         reason = excluded.reason,
         updated_at = excluded.updated_at`,
    ).bind(ip, ABUSE.threshold, now, until, String(reason).slice(0, 80), new Date(now).toISOString()).run();
    return true;
  } catch (err) {
    console.error('security block failed', err.message);
    return false;
  }
}

/** Release an address and clear its strikes. */
export async function unblockIp(db, ip) {
  if (!db || !ip) return false;
  try {
    await ready(db);
    await db.prepare('DELETE FROM security_ips WHERE ip = ?').bind(ip).run();
    return true;
  } catch (err) {
    console.error('security unblock failed', err.message);
    return false;
  }
}

/** Unexpired blocks, newest first, for the owner. */
export async function listBlocked(db, now = Date.now(), limit = 100) {
  if (!db) return [];
  try {
    await ready(db);
    const { results } = await db.prepare(
      'SELECT ip, strikes, blocked_until, reason, updated_at FROM security_ips WHERE blocked_until > ? ORDER BY blocked_until DESC LIMIT ?',
    ).bind(now, Math.max(1, Math.min(200, Number(limit) || 100))).all();
    return (results || []).map((row) => ({
      ip: row.ip,
      strikes: Number(row.strikes) || 0,
      blockedUntil: new Date(Number(row.blocked_until)).toISOString(),
      reason: row.reason || '',
      updatedAt: row.updated_at || '',
    }));
  } catch (err) {
    console.error('security list failed', err.message);
    return [];
  }
}
