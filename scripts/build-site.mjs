/**
 * Packs what Sites deploys: the built app as static assets and the Worker that
 * serves it (API routes plus the digest) as one bundled module.
 *
 * Used by `npm run build:site`; the output directory is the manifest's root.
 */
import { cp, mkdir, rm } from 'node:fs/promises';
import { build } from 'esbuild';

const OUT = 'freebuff-sites-build';

await rm(`${OUT}/assets`, { recursive: true, force: true });
await rm(`${OUT}/worker.js`, { force: true });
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

console.log(`${OUT}/assets and ${OUT}/worker.js are ready to deploy.`);
