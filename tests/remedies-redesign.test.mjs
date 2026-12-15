import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  deduplicateSources, sourceDisplayName, sourceDisplay, triggerChip, formatTriggerChip, formatMetaRow,
  triggerLabel,
} from '../src/lib/remedies.js';
import { esc } from '../src/lib/format.js';

test('deduplicateSources merges same id and locator and combines backs', () => {
  const refs = [
    { source_id: 's1', supports: 'step', step_index: 0 },
    { source_id: 's1', supports: 'step', step_index: 0 },
  ];
  const remedy = { triggers: [], steps: ['a', 'b'] };
  const out = deduplicateSources(refs, remedy);
  assert.equal(out.length, 1);
  assert.equal(out[0].backs.length, 1);
  assert.match(out[0].backs[0], /Backs step 1/);
});

test('deduplicateSources keeps different locators apart', () => {
  const refs = [
    { source_id: 's1', supports: 'step', step_index: 0 },
    { source_id: 's1', supports: 'step', step_index: 1 },
  ];
  const remedy = { triggers: [], steps: ['a', 'b'] };
  const out = deduplicateSources(refs, remedy);
  assert.equal(out.length, 2);
});

test('sourceDisplayName is short', () => {
  const name = sourceDisplayName('Antoine Lawlor, \'Ever Ancient, Ever New: The Art and Practice of Lectio Divina\', USCCB (2015), pp. 1–2');
  assert.ok(name.length <= 60);
});

test('sourceDisplay does not leak URL fragments', () => {
  const { label } = sourceDisplay("William Lilly, Christian Astrology (1659), Book I, ch. 8, 'Of the Planet SATURN, and his Signification', p. 57, ,_1659).djvu/82");
  assert.ok(!label.includes('djvu'));
  assert.ok(!label.includes('_1659'));
});

test('triggerChip formats aspect with glyphs and orb', () => {
  const chip = triggerChip({ type: 'aspect', a: 'Saturn', b: 'Moon', aspects: ['square'] }, 'Saturn Moon square, orb 1.2°, natal');
  assert.equal(chip.compact, '♄ □ ☽ 1.2°');
  assert.match(chip.label, /Saturn square Moon/);
});

test('formatTriggerChip returns compact string', () => {
  assert.equal(formatTriggerChip({ type: 'numerology', field: 'lifePath', values: [7] }), 'Life Path 7');
});

test('formatMetaRow formats duration, effort and timing', () => {
  const row = formatMetaRow({ duration: '15 min', effort: 'low', timing: 'Saturday' });
  assert.equal(row, '15 min · Low effort · Saturday');
});

test('esc escapes link text and titles', () => {
  assert.equal(esc('<a>'), '&lt;a&gt;');
});
