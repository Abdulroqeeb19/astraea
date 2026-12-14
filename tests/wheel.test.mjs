/**
 * The chart wheel is drawn as plain SVG markup, so the standard layout can be
 * checked without a browser.
 *
 * The tests read geometry only: where a mark starts, how long it is and which
 * way it points. They do not read colours, opacities or stroke widths, so a
 * restyle that keeps the standard layout still passes. What fails is a layout
 * drift: per-degree ticks, a tinted zodiac band, or an Ascendant that leaves
 * the left edge.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderWheel } from '../src/ui/wheel.js';

const SIZE = 660;
const CENTRE = SIZE / 2;

const asc = 195.4;
const mc = 112.1;
const cusps = [0];
for (let h = 1; h <= 12; h++) cusps[h] = (asc + (h - 1) * 30.1) % 360;

const NATAL = {
  asc,
  mc,
  cusps,
  points: {
    sun: { lon: 84.2 },
    moon: { lon: 250.6 },
    mercury: { lon: 68.9 },
  },
  placements: [
    { body: 'sun', lon: 84.2, retro: false },
    { body: 'moon', lon: 250.6, retro: false },
    { body: 'mercury', lon: 68.9, retro: true },
  ],
  aspects: [
    { key: 'trine', tone: 'easy', exactness: 0.6, a: 'sun', b: 'moon' },
    { key: 'square', tone: 'hard', exactness: 0.4, a: 'sun', b: 'mercury' },
  ],
};

const attrs = (tag) => Object.fromEntries(
  [...tag.matchAll(/([a-zA-Z0-9-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]),
);

const SVG = renderWheel(NATAL);
const lines = [...SVG.matchAll(/<line\b[^>]*>/g)].map((m) => attrs(m[0]));
const paths = [...SVG.matchAll(/<path\b[^>]*>/g)].map((m) => attrs(m[0]));

const x = (el, end) => Number(el[`x${end}`]);
const y = (el, end) => Number(el[`y${end}`]);
const length = (el) => Math.hypot(x(el, 2) - x(el, 1), y(el, 2) - y(el, 1));
const startRadius = (el) => Math.hypot(x(el, 1) - CENTRE, y(el, 1) - CENTRE);

/** Screen angle of a point, in degrees, the way the wheel lays it out. */
const angleAt = (px, py) => {
  const deg = (Math.atan2(CENTRE - py, px - CENTRE) * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
};
const angleOf = (el) => angleAt(x(el, 1), y(el, 1));

const near = (a, b, tol) => Math.abs(a - b) <= tol;

function assertEvenSpacing(marks, step, what) {
  const angles = marks.map(angleOf).sort((a, b) => a - b);
  angles.forEach((deg, i) => {
    const next = i === angles.length - 1 ? angles[0] + 360 : angles[i + 1];
    assert.ok(near(next - deg, step, 0.2),
      `${what} at ${deg.toFixed(1)} and ${next.toFixed(1)} are ${(next - deg).toFixed(1)} degrees apart, not ${step}`);
  });
}

/**
 * The degree ticks are the short radial marks. They all start on one ring, so
 * take the ring that carries the most short marks: that finds the ticks
 * whatever their colour, width or exact length.
 */
function degreeTicks() {
  const rings = new Map();
  for (const el of lines.filter((l) => length(l) <= 20)) {
    const ring = Math.round(startRadius(el));
    rings.set(ring, [...(rings.get(ring) || []), el]);
  }
  return [...rings.values()].reduce((a, b) => (b.length > a.length ? b : a));
}

const mod360 = (deg) => ((deg % 360) + 360) % 360;

/**
 * The wheel draws a tick every five degrees, from 0 degrees round to 355, in
 * that order. Read those marks back and unwind them into one running value, so
 * the step from one tick to the next is a signed turn on screen: positive is
 * counter-clockwise. `angleAt` already turns the SVG y-axis the right way up,
 * so these are screen angles.
 */
function tickTurns() {
  const marks = degreeTicks();
  const turns = [angleOf(marks[0])];
  for (const el of marks.slice(1)) {
    const last = turns[turns.length - 1];
    turns.push(last + (((angleOf(el) - last + 540) % 360) - 180));
  }
  return turns;
}

const TICKS = tickTurns();

/**
 * The wheel's longitude to screen angle mapping, rebuilt from the drawn ticks:
 * tick i is longitude i x 5, so a straight line through them gives the angle
 * for any longitude. The wheel keeps this function private, and the tests do
 * not change the source, so the mapping comes from the picture itself.
 */
function lonAngle(lon) {
  const step = (TICKS[TICKS.length - 1] - TICKS[0]) / (TICKS.length - 1);
  return TICKS[0] + step * (mod360(lon) / 5);
}

test('degree ticks are only every five degrees, with a long tick every thirty', () => {
  const ticks = degreeTicks();
  assert.equal(ticks.length, 360 / 5, 'one tick every five degrees around the wheel');
  assertEvenSpacing(ticks, 5, 'ticks');

  /* Coordinates are rounded to a tenth, so compare lengths loosely. */
  const longest = Math.max(...ticks.map(length));
  const boundaries = ticks.filter((el) => near(length(el), longest, 0.2));
  assert.equal(boundaries.length, 12, 'one longer tick at each sign boundary');
  assertEvenSpacing(boundaries, 30, 'boundary ticks');
});

test('the zodiac band is outlined, not tinted by element', () => {
  assert.ok(paths.length >= 12, 'the twelve sign cells are drawn');
  for (const cell of paths) {
    assert.equal(cell.fill, 'none', 'a sign cell has no fill');
    assert.ok(cell.stroke, 'a sign cell keeps an outline');
  }
});

test('the Ascendant sits on the left of the wheel', () => {
  /* The Ascendant axis is the level line that leaves the centre to the left.
     Its colour says nothing about the layout, so the test does not read it. */
  const leftward = lines.filter((el) => startRadius(el) < 60
    && near(y(el, 1), CENTRE, 0.2) && near(y(el, 2), CENTRE, 0.2)
    && x(el, 2) < x(el, 1));
  assert.equal(leftward.length, 1, 'one level axis leaves the centre to the left');

  const label = SVG.match(/<text\b[^>]*>ASC<\/text>/);
  assert.ok(label, 'the Ascendant is labelled');
  const at = attrs(label[0]);
  assert.ok(near(angleAt(Number(at.x), Number(at.y)), 180, 2), "the Ascendant label sits at 9 o'clock");
});

test('the zodiac runs counter-clockwise, one sign every thirty degrees', () => {
  /* Ticks 0, 6 and 12 sit at longitude 0, 30 and 60 degrees: Aries, Taurus and
     Gemini. A positive turn is counter-clockwise on screen. */
  const signs = [0, 6, 12].map((i) => TICKS[i]);
  signs.slice(1).forEach((deg, i) => {
    const turn = deg - signs[i];
    assert.ok(near(turn, 30, 0.3),
      `sign ${i + 1} to sign ${i + 2} turns ${turn.toFixed(2)} degrees, not 30 counter-clockwise`);
  });
});

test('the Ascendant label sits at the Ascendant longitude', () => {
  const label = SVG.match(/<text\b[^>]*>ASC<\/text>/);
  assert.ok(label, 'the Ascendant is labelled');
  const at = attrs(label[0]);

  const drawn = angleAt(Number(at.x), Number(at.y));
  const expected = mod360(lonAngle(asc));
  const diff = Math.min(mod360(drawn - expected), mod360(expected - drawn));

  /* The label anchor sits a few pixels below its radial point, so allow one
     degree. A label put at another angle is far further off than that. */
  assert.ok(diff <= 1,
    `the Ascendant label is ${diff.toFixed(2)} degrees from ${expected.toFixed(2)}`);
});

test('the MC and DSC labels sit at their own longitudes', () => {
  /* The same check as the Ascendant label, for the other two labelled axes. */
  for (const [name, lon] of [['MC', mc], ['DSC', asc + 180]]) {
    const label = SVG.match(new RegExp(`<text\\b[^>]*>${name}</text>`));
    assert.ok(label, `the ${name} axis is labelled`);
    const at = attrs(label[0]);

    const drawn = angleAt(Number(at.x), Number(at.y));
    const expected = mod360(lonAngle(lon));
    const diff = Math.min(mod360(drawn - expected), mod360(expected - drawn));

    assert.ok(diff <= 1,
      `the ${name} label is ${diff.toFixed(2)} degrees from ${expected.toFixed(2)}`);
  }
});
