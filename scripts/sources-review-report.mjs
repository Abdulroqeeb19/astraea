import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const sources = JSON.parse(readFileSync(join(ROOT, 'src/data/sources.json'), 'utf8'));
const remedies = [];
const files = ['module-a.json','module-b.json','module-c.json','d-islamic.json','d-christian.json','d-yoruba.json','d-igbo.json'];
for (const f of files) {
  remedies.push(...JSON.parse(readFileSync(join(ROOT, 'src/data/remedies', f), 'utf8')));
}

const byStatus = {};
const byModule = {};
const byTradition = {};
for (const s of sources) {
  byStatus[s.status] = (byStatus[s.status] || 0) + 1;
  for (const m of (s.modules || [])) byModule[m] = (byModule[m] || 0) + 1;
  const t = s.tradition || '(none)';
  byTradition[t] = (byTradition[t] || 0) + 1;
}

console.log('Source review report');
console.log('Total sources:', sources.length);
console.log('');
console.log('By status:');
for (const [k, v] of Object.entries(byStatus)) console.log(`  ${k}: ${v}`);
console.log('');
console.log('By module:');
for (const [k, v] of Object.entries(byModule)) console.log(`  ${k}: ${v}`);
console.log('');
console.log('By tradition:');
for (const [k, v] of Object.entries(byTradition)) console.log(`  ${k}: ${v}`);
console.log('');
console.log('Needs review items:');
const needs = sources.filter((s) => s.status === 'needs_review');
for (const s of needs) {
  console.log(`  ${s.id} | ${s.title} | ${s.url} | modules: ${(s.modules || []).join(',')}`);
}
console.log('');
console.log('Total needs_review:', needs.length);
