/**
 * Structured logs, one JSON object per line.
 *
 * Cloudflare keeps Worker logs for a short window and they are read by humans
 * and by `wrangler tail` alike, so every line carries the same shape: a
 * timestamp, a level, an event name and whatever fields the caller added. A
 * request id joins the lines of one request together, which is what makes
 * "did this subscriber get their mail?" answerable at all.
 *
 * Addresses are personal data, so only a masked form is ever logged.
 */
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

/** `ada@example.com` -> `a**@example.com`, and never the whole address. */
export function maskEmail(email) {
  const text = String(email || '');
  const at = text.lastIndexOf('@');
  if (at < 1) return text ? '***' : '';
  const name = text.slice(0, at);
  const domain = text.slice(at + 1);
  const head = name.slice(0, 1);
  return `${head}${'*'.repeat(Math.max(2, Math.min(6, name.length - 1)))}@${domain}`;
}

function levelOf(env) {
  const name = String(env && env.LOG_LEVEL ? env.LOG_LEVEL : 'info').toLowerCase();
  return LEVELS[name] ?? LEVELS.info;
}

/**
 * A logger bound to some fields. `child()` adds more (a subscriber id, an
 * order reference) without repeating them on every call.
 */
export function createLogger(env, base = {}) {
  const min = levelOf(env);
  const write = (level, event, fields = {}) => {
    if (LEVELS[level] < min) return;
    let line;
    try {
      line = JSON.stringify({ ts: new Date().toISOString(), level, event, ...base, ...fields });
    } catch {
      line = JSON.stringify({ ts: new Date().toISOString(), level, event, ...base, fields: '[unserialisable]' });
    }
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
  };
  return {
    debug: (event, fields) => write('debug', event, fields),
    info: (event, fields) => write('info', event, fields),
    warn: (event, fields) => write('warn', event, fields),
    error: (event, fields) => write('error', event, fields),
    child: (fields) => createLogger(env, { ...base, ...fields }),
  };
}

/** A logger shaped like `console`, for code that only knows log/log/error. */
export function consoleShim(logger) {
  return {
    log: (message, fields) => logger.info('log', { message: String(message), ...(fields || {}) }),
    error: (message, fields) => logger.error('log', { message: String(message), ...(fields || {}) }),
  };
}
