import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRemedy } from '../src/lib/remedies.js';

const base = {
  id: 'test', module: 'A', tradition: null, title: 'Test', summary: 'Test',
  steps: ['Test'], timing: 'Any day', duration: '1 minute', effort: 'low',
  safety_notes: [], sources: ['test'], review_status: 'needs_review', tone: 'calm',
};

function evaluate(trigger, ctx) {
  return evaluateRemedy({ ...base, triggers: [trigger] }, ctx);
}

test('dignity trigger matches a computed essential dignity', () => {
  const r = evaluate({ type: 'dignity', body: 'Mercury', states: ['domicile'] }, {
    natal: { placements: [{ body: 'Mercury', sign: 2 }] }, num: {}, transits: [],
  });
  assert.equal(r.ok, true);
  assert.match(r.matchedTriggers[0], /Domicile/);
});

test('dignity trigger rejects a dignity the body does not hold', () => {
  const r = evaluate({ type: 'dignity', body: 'Mercury', states: ['fall'] }, {
    natal: { placements: [{ body: 'Mercury', sign: 2 }] }, num: {}, transits: [],
  });
  assert.equal(r.ok, false);
});

test('dignity trigger uses an explicit sign', () => {
  const r = evaluate({ type: 'dignity', body: 'Mercury', sign: 11, states: ['detriment'] }, {
    natal: { placements: [] }, num: {}, transits: [],
  });
  assert.equal(r.ok, true);
  assert.match(r.matchedTriggers[0], /Detriment/);
});

test('challenge trigger matches any challenge position', () => {
  const r = evaluate({ type: 'numerology', field: 'challenges', values: [2] }, {
    natal: { placements: [] }, num: { challenges: { first: 1, second: 2, third: 3, main: 1 } }, transits: [],
  });
  assert.equal(r.ok, true);
  assert.match(r.matchedTriggers[0], /Challenge numbers 1, 2, 3, 1/);
});

test('challengeNumbers alias matches', () => {
  const r = evaluate({ type: 'numerology', field: 'challengeNumbers', values: [3] }, {
    natal: { placements: [] }, num: { challenges: { first: 1, second: 2, third: 3, main: 1 } }, transits: [],
  });
  assert.equal(r.ok, true);
});

test('challenge trigger rejects a number that is not present', () => {
  const r = evaluate({ type: 'numerology', field: 'challenges', values: [9] }, {
    natal: { placements: [] }, num: { challenges: { first: 1, second: 2, third: 3, main: 1 } }, transits: [],
  });
  assert.equal(r.ok, false);
});

test('karmic debt array trigger still matches', () => {
  const r = evaluate({ type: 'numerology', field: 'karmicDebts', values: [19] }, {
    natal: { placements: [] }, num: { karmicDebts: [13, 19] }, transits: [],
  });
  assert.equal(r.ok, true);
});

test('matched trigger details expose trigger index, value and source', () => {
  const remedy = {
    ...base,
    triggers: [{ type: 'aspect', a: 'Saturn', b: 'Moon', aspects: ['square'], maxOrb: 3 }],
    source_refs: [{ source_id: 'src-x', supports: 'trigger', step_index: null, trigger_id: 0, claim_note: null, quote: null }],
  };
  const r = evaluateRemedy(remedy, {
    natal: { aspects: [{ a: 'Saturn', b: 'Moon', key: 'square', name: 'square', orb: 1.2 }], placements: [] },
    num: {}, transits: [],
  });
  assert.equal(r.ok, true);
  assert.equal(r.matchedTriggerDetails.length, 1);
  assert.equal(r.matchedTriggerDetails[0].index, 0);
  assert.equal(r.matchedTriggerDetails[0].sources.length, 1);
  assert.equal(r.matchedTriggerDetails[0].sources[0].source_id, 'src-x');
});

test('matched trigger with no source reports none', () => {
  const remedy = {
    ...base,
    triggers: [{ type: 'aspect', a: 'Saturn', b: 'Moon', aspects: ['square'], maxOrb: 3 }],
    source_refs: [],
  };
  const r = evaluateRemedy(remedy, {
    natal: { aspects: [{ a: 'Saturn', b: 'Moon', key: 'square', name: 'square', orb: 1.2 }], placements: [] },
    num: {}, transits: [],
  });
  assert.equal(r.ok, true);
  assert.equal(r.matchedTriggerDetails[0].sources.length, 0);
});
