import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const DATA_DIR = join(ROOT, 'src/data/remedies');
const SOURCES_FILE = join(ROOT, 'src/data/sources.json');

function guessType(url, title) {
  const u = String(url).toLowerCase();
  if (u.includes('books.google.com') || u.includes('archive.org') || u.endsWith('.pdf')) return 'book';
  if (u.includes('penelope.uchicago.edu') || u.includes('wikisource.org') || u.includes('quran.com') || u.includes('biblegateway.com') || u.includes('sunnah.com') || u.includes('oca.org') || u.includes('usccb.org')) return 'primary_text';
  if (u.includes('journals.') || u.includes('doi.org') || u.includes('springer.com') || u.includes('ajol.info') || u.includes('scirp.net') || u.includes('academicjournals.org') || u.includes('arcjournals.org') || u.includes('abjournals.org') || u.includes('igbostudies.org') || u.includes('ijih.org') || u.includes('theconversation.com') || u.includes('globalcritical.barefield.ua.edu')) return 'scholarly';
  if (u.includes('feliciabender.com')) return 'practitioner';
  if (u.includes('nhs') || u.includes('nasa.gov') || u.includes('khanacademy.org') || u.includes('contemplativeoutreach.org') || u.includes('ignatianspirituality.com') || u.includes('metmuseum.org') || u.includes('astrostyle.com') || u.includes('astrology.com')) return 'reference';
  return 'other';
}

function extractUrl(raw) {
  const text = String(raw);
  const idx = text.indexOf('http');
  if (idx < 0) return '';
  let end = text.length;
  for (let i = idx; i < text.length; i++) {
    const c = text[i];
    if (c === ' ' || c === ')' || c === ',' || c === ';') { end = i; break; }
  }
  return text.slice(idx, end).replace(/[),.;]+$/, '');
}

function extractTitle(raw, url) {
  const rest = String(raw).replace(url, '').trim();
  return rest.replace(/[, ]+$/, '').trim() || url;
}

const files = readdirSync(DATA_DIR).filter((f) => f.endsWith('.json')).sort();
const remediesByFile = {};
for (const f of files) {
  remediesByFile[f] = JSON.parse(readFileSync(join(DATA_DIR, f), 'utf8'));
}

const sourceByUrl = new Map();
const usage = new Map();
let counter = 0;
for (const [file, list] of Object.entries(remediesByFile)) {
  for (const r of list) {
    for (const raw of (r.sources || [])) {
      const url = extractUrl(raw);
      if (!url) continue;
      if (!sourceByUrl.has(url)) {
        const title = extractTitle(raw, url);
        sourceByUrl.set(url, {
          id: 'src-' + (++counter),
          title,
          url,
          source_type: guessType(url, title),
          tradition: null,
          modules: [],
          plain_summary: null,
          summary_status: 'none',
          status: 'needs_review',
          reviewed_by: null,
          reviewed_on: null,
          review_note: null,
        });
      }
      if (!usage.has(url)) usage.set(url, { modules: new Set(), traditions: new Set() });
      usage.get(url).modules.add(r.module);
      usage.get(url).traditions.add(r.tradition);
    }
  }
}

for (const [url, src] of sourceByUrl.entries()) {
  const u = usage.get(url);
  src.modules = [...u.modules].sort();
  const trads = [...u.traditions].filter((t) => t !== null && t !== undefined);
  const uniq = new Set(trads);
  src.tradition = uniq.size === 1 ? [...uniq][0] : null;
}

const sources = [...sourceByUrl.values()].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
writeFileSync(SOURCES_FILE, JSON.stringify(sources, null, 2) + '\n', 'utf8');

const urlToId = new Map([...sourceByUrl.entries()].map(([u, s]) => [u, s.id]));
let totalRefs = 0;
for (const [file, list] of Object.entries(remediesByFile)) {
  for (const r of list) {
    const refs = [];
    for (const raw of (r.sources || [])) {
      const url = extractUrl(raw);
      const id = urlToId.get(url);
      if (!id) continue;
      refs.push({
        source_id: id,
        supports: 'summary',
        step_index: null,
        trigger_id: null,
        claim_note: null,
        quote: null,
      });
      totalRefs++;
    }
    delete r.sources;
    r.source_refs = refs;
  }
  writeFileSync(join(DATA_DIR, file), JSON.stringify(list, null, 2) + '\n', 'utf8');
}

const byType = {};
const byStatus = {};
for (const s of sources) {
  byType[s.source_type] = (byType[s.source_type] || 0) + 1;
  byStatus[s.status] = (byStatus[s.status] || 0) + 1;
}
console.log('Migration summary');
console.log('sources created:', sources.length);
console.log('source strings replaced:', totalRefs);
console.log('by source_type:', byType);
console.log('by status:', byStatus);
console.log('remedies updated:', Object.values(remediesByFile).reduce((a, l) => a + l.length, 0));
console.log('source_refs created:', totalRefs);
