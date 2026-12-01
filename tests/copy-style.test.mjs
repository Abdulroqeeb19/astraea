/**
 * The prose a reader sees: outgoing mail and the two documents at the root.
 * It is written in plain punctuation, and this keeps it that way: em dashes,
 * curly quotes, ellipses, arrows and the middle dot are the marks a generated
 * draft leaves behind. Astronomy glyphs (☉, ☽, ♈ and the aspect symbols) are
 * not covered here: they are chart notation, not decoration.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const DOCUMENTS = ['worker/templates.js', 'README.md', 'BACKUP.md'];

const MARKS = {
  'em dash': /\u2014/,
  'en dash': /\u2013/,
  'curly quote': /[\u2018\u2019\u201c\u201d]/,
  ellipsis: /\u2026/,
  arrow: /\u2192/,
  'middle dot': /\u00b7/,
};

test('the mail templates and root documents use plain punctuation', () => {
  for (const file of DOCUMENTS) {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    for (const [name, pattern] of Object.entries(MARKS)) {
      const hit = text.match(pattern);
      if (hit) assert.fail(`${file} contains a ${name} at character ${hit.index}`);
    }
  }
});
