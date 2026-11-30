/**
 * Tell IndexNow (Bing, Yandex and the other engines that share the endpoint)
 * that the site changed.
 *
 *   INDEXNOW_KEY=<your key> node scripts/indexnow.mjs
 *   INDEXNOW_KEY=<your key> node scripts/indexnow.mjs --dry
 *
 * Set INDEXNOW_KEY as a secret on the deployment as well: the Worker serves the
 * key file at /<key>.txt, which is how the endpoint proves you own the host.
 *
 * The URL list is read from the live sitemap, so this script can never announce
 * a page the sitemap does not list.
 */
import { normalizeOrigin } from '../worker/seo/config.js';

const ORIGIN = normalizeOrigin(process.env.APP_URL) || 'https://astraea-project-hrsbi6.freebuff.site';
const KEY = String(process.env.INDEXNOW_KEY || '').trim();
const dry = process.argv.includes('--dry');

if (!KEY) {
  console.error('INDEXNOW_KEY is not set. Set it as a project secret and in this environment, then run again.');
  process.exit(1);
}

async function main() {
  const sitemapUrl = `${ORIGIN}/sitemap.xml`;
  const res = await fetch(sitemapUrl);
  if (!res.ok) throw new Error(`sitemap answered ${res.status}`);
  const xml = await res.text();
  const urlList = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  if (!urlList.length) throw new Error('the sitemap listed no URLs');

  const keyFile = await fetch(`${ORIGIN}/${KEY}.txt`);
  const keyBody = keyFile.ok ? (await keyFile.text()).trim() : '';
  if (keyBody !== KEY) {
    throw new Error(`the key file at ${ORIGIN}/${KEY}.txt did not return the key (status ${keyFile.status})`);
  }

  const payload = {
    host: new URL(ORIGIN).host,
    key: KEY,
    keyLocation: `${ORIGIN}/${KEY}.txt`,
    urlList,
  };

  console.log(`IndexNow: ${urlList.length} URLs from ${sitemapUrl}`);
  for (const url of urlList) console.log(`  ${url}`);
  if (dry) {
    console.log('Dry run: nothing submitted.');
    return;
  }

  const submit = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(payload),
  });
  console.log(`Submitted: HTTP ${submit.status} ${submit.statusText}`);
  if (!submit.ok) {
    console.error(await submit.text().catch(() => ''));
    process.exit(2);
  }
}

main().catch((err) => {
  console.error(`IndexNow failed: ${err.message}`);
  process.exit(1);
});
