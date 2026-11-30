/**
 * Packs what Sites deploys: the built app as static assets, the Worker that
 * serves it (API routes plus the public pages), and the manifest that names
 * them.
 *
 * The manifest is written here rather than kept by hand. An earlier copy
 * pointed at `worker/index.js`, a directory an older build had left in the
 * output folder, so every deploy published that stale bundle while the fresh
 * `worker.js` sat beside it unused.
 */
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const OUT = 'freebuff-sites-build';

const MANIFEST = {
  entrypoint: 'index.js',
  compatibilityDate: '2026-10-01',
  compatibilityFlags: [],
  modules: [{ name: 'index.js', type: 'esm', path: 'worker.js' }],
  spa: true,
  assetsDirectory: 'assets',
};

await rm(`${OUT}/worker`, { recursive: true, force: true });
await rm(`${OUT}/worker.js`, { force: true });
await rm(`${OUT}/assets`, { recursive: true, force: true });
await mkdir(`${OUT}/assets`, { recursive: true });
await cp('dist', `${OUT}/assets`, { recursive: true });

await build({
  entryPoints: ['worker/index.js'],
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  mainFields: ['module', 'main'],
  outfile: `${OUT}/worker.js`,
  legalComments: 'none',
});

await writeFile(`${OUT}/manifest.json`, `${JSON.stringify(MANIFEST, null, 2)}\n`);

console.log(`${OUT}/assets, worker.js and manifest.json are ready to deploy.`);
