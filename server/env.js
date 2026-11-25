import fs from 'node:fs';

/** Minimal .env loader so the service runs with plain `node server/api.js`. */
export function loadEnv(file = '.env') {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch { return; }
  for (const line of raw.split('\n')) {
    const text = line.trim();
    if (!text || text.startsWith('#') || !text.includes('=')) continue;
    const i = text.indexOf('=');
    const key = text.slice(0, i).trim();
    if (!key || key in process.env) continue;
    process.env[key] = text.slice(i + 1).trim().replace(/^["']|["']$/g, '');
  }
}
