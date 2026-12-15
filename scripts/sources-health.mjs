import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const FILES = ['module-a.json','module-b.json','module-c.json','d-islamic.json','d-christian.json','d-yoruba.json','d-igbo.json'];

export function collectUrls() {
  const urls = new Set();
  for (const f of FILES) {
    const list = JSON.parse(readFileSync(join(ROOT, 'src/data/remedies', f), 'utf8'));
    for (const r of list) {
      for (const ref of (r.source_refs || [])) {
        // resolved later
      }
    }
  }
  const sources = JSON.parse(readFileSync(join(ROOT, 'src/data/sources.json'), 'utf8'));
  for (const s of sources) urls.add(s.url);
  return [...urls];
}

export function classifyOutcome({ status, finalUrl, originalUrl, error }) {
  if (error) return 'broken';
  if (status >= 200 && status < 300) {
    if (finalUrl && finalUrl !== originalUrl) return 'redirected';
    return 'ok';
  }
  if (status === 404 || status === 410) return 'broken';
  if (status === 401 || status === 403 || status === 429) return 'unverifiable';
  if (status >= 500) return 'broken';
  if (status >= 300 && status < 400) return 'redirected';
  return 'broken';
}

async function fetchWithTimeout(url, method, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': 'Cosmoryth-SourceHealth/1.0 (+https://github.com/Abdulroqeeb19/astraea)' },
    });
    return { status: res.status, finalUrl: res.url, error: null };
  } catch (e) {
    return { status: 0, finalUrl: url, error: e?.name === 'AbortError' ? 'timeout' : (e?.message || 'network error') };
  } finally {
    clearTimeout(timer);
  }
}

export async function checkUrl(url) {
  // HEAD then GET fallback
  let result = await fetchWithTimeout(url, 'HEAD', 10000);
  if (result.error || result.status === 405 || result.status === 501 || result.status === 403) {
    // fallback GET for method not allowed or blocked-ish
    const getRes = await fetchWithTimeout(url, 'GET', 10000);
    if (!result.error && result.status < 400) {
      // keep HEAD result if ok
    } else {
      result = getRes;
    }
  }
  // retry once on network error or 5xx
  if (result.error || result.status >= 500) {
    const retry = await fetchWithTimeout(url, 'GET', 10000);
    if (!retry.error) result = retry;
  }
  const classification = classifyOutcome({ status: result.status, finalUrl: result.finalUrl, originalUrl: url, error: result.error });
  return {
    url,
    status: result.status,
    finalUrl: result.finalUrl,
    error: result.error,
    classification,
  };
}

async function runWithConcurrency(items, limit, fn) {
  const results = [];
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const idx = i++;
      results[idx] = await fn(items[idx]);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

async function main() {
  const urls = collectUrls();
  const results = await runWithConcurrency(urls, 5, checkUrl);
  const summary = { ok: 0, redirected: 0, broken: 0, unverifiable: 0 };
  for (const r of results) summary[r.classification] = (summary[r.classification] || 0) + 1;

  // readable table
  console.log('| URL | Status | Classification | Final URL |');
  console.log('|---|---|---|---|');
  for (const r of results) {
    console.log(`| ${r.url} | ${r.status || r.error} | ${r.classification} | ${r.finalUrl} |`);
  }
  console.log('');
  console.log('Summary:', JSON.stringify(summary));

  writeFileSync('source-health-report.json', JSON.stringify({ generatedAt: new Date().toISOString(), summary, results }, null, 2));
}

if (process.argv[1] && process.argv[1].endsWith('sources-health.mjs')) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
