/**
 * The prose a reader sees: outgoing mail, the two documents at the root, and
 * the copy the site itself renders (templates' data, the guide, and every UI
 * module). It is written in plain punctuation, and this keeps it that way: em
 * dashes, curly quotes, ellipses, arrows and the middle dot are the marks a
 * generated draft leaves behind.
 *
 * Astronomy glyphs (☉, ☽, ♈ and the aspect symbols) and the degree sign are
 * not covered: they are chart notation, not decoration, and the dashboard
 * cannot show a placement without them.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { buildNatalChart } from '../src/astro/chart.js';
import { numerology } from '../src/astro/numerology.js';
import { buildPlan } from '../src/lib/remedy-plan.js';
import { SOURCES, formatMetaRow, sourceDisplayName } from '../src/lib/remedies.js';

/** Whole files that are prose all the way down. */
const PROSE = ['worker/templates.js', 'README.md', 'BACKUP.md'];

/** Code files whose reader-facing text is in their string literals. */
const UI_COPY = [
  'src/data/content.js',
  'src/lib/site-guide.js',
  'src/lib/site-footer.js',
  ...readdirSync(new URL('../src/ui', import.meta.url))
    .filter((name) => name.endsWith('.js'))
    .sort()
    .map((name) => `src/ui/${name}`),
];

const MARKS = {
  'em dash': /\u2014/g,
  'en dash': /\u2013/g,
  'curly quote': /[\u2018\u2019\u201c\u201d]/g,
  ellipsis: /\u2026/g,
  arrow: /\u2192/g,
  'middle dot': /\u00b7/g,
};

/** Every single, double and template literal in a module, escapes intact. */
const literals = (source) => [...source.matchAll(/(["'`])((?:\\.|(?!\1)[^\\])*)\1/gs)].map((m) => m[2]);

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

/** The first mark in a piece of text, or null. */
function firstMark(text) {
  for (const [name, pattern] of Object.entries(MARKS)) {
    const hit = new RegExp(pattern.source, 'u').exec(text);
    if (hit) return { name, index: hit.index, mark: hit[0] };
  }
  return null;
}

test('the mail templates and root documents use plain punctuation', () => {
  for (const file of PROSE) {
    const hit = firstMark(read(file));
    if (hit) assert.fail(`${file}: ${hit.name} found (${JSON.stringify(hit.mark)}) at character ${hit.index}`);
  }
});

test('the app and public pages keep a visible keyboard focus ring', () => {
  assert.match(read('src/styles.css'), /:focus-visible\s*\{\s*outline:\s*2px solid var\(--focus\)/);
  assert.match(read('worker/seo/render.js'), /:focus-visible\{outline:2px solid var\(--gold2\)/);
  for (const file of ['src/styles.css', 'worker/seo/render.js']) {
    assert.doesNotMatch(read(file), /outline:\s*(none|0)\s*[;}]/, `${file} removes a focus outline`);
  }
});

test('the site copy shown to visitors uses plain punctuation', () => {
  for (const file of UI_COPY) {
    for (const text of literals(read(file))) {
      const hit = firstMark(text);
      if (!hit) continue;
      const context = text.slice(Math.max(0, hit.index - 30), hit.index + 30).replace(/\s+/g, ' ');
      assert.fail(`${file}: ${hit.name} found (${JSON.stringify(hit.mark)}) in: ${context}`);
    }
  }
});

test('library match rules add one closing period to safety notes', () => {
  const dateUTC = new Date('1990-06-15T18:32:00Z');
  const natal = buildNatalChart({
    name: 'Alex Rivera', dateUTC, lat: 40.7128, lon: -74.006, offset: -4,
    place: 'New York, NY', houseSystem: 'placidus',
  });
  natal.approx = false;
  const num = numerology({ name: 'Alex Rivera', dateUTC, offset: -4, currentDate: new Date('2026-12-29T12:00:00Z') });
  const plan = buildPlan({ natal, num, traditionChoice: 'all', budget: 40 });
  const rules = plan.library.map((row) => row.matchRule).filter(Boolean);
  assert.ok(rules.length > 0);
  for (const rule of rules) {
    assert.doesNotMatch(rule, /\.\./, `doubled period in: ${rule}`);
    assert.match(rule, /[^.]\.$/);
  }
});

test('source labels and remedy meta rows do not use a middle dot', () => {
  for (const source of SOURCES) {
    const label = sourceDisplayName(source);
    assert.doesNotMatch(label, /\u00b7/, `middle dot in source label: ${label}`);
  }
  assert.equal(sourceDisplayName({ title: 'Plato, The Republic, https://example.org/republic' }), 'Plato, The Republic');
  const meta = formatMetaRow({ duration: '10 minutes', effort: 'low', timing: 'Morning' });
  assert.equal(meta, '10 minutes, Low effort, Morning');
  assert.doesNotMatch(meta, /\u00b7/);
});
