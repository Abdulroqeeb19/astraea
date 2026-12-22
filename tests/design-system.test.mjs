/**
 * Design system contracts: one type scale with a readable floor, one glyph
 * scale, contrast in both themes, a chart wheel that follows the theme, and a
 * Part of Fortune glyph in the symbol font.
 *
 * The checks read the real stylesheet and the real renderers, so a new rule
 * that drops a label under 11px, paints text in the dark fill gold, or puts a
 * black wheel back on the light page fails here.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SIGNS, PLANETS, bodyName } from '../src/data/content.js';
import { ASPECTS } from '../src/astro/chart.js';
import { renderWheel, renderBiWheel, WHEEL_DARK_VARS } from '../src/ui/wheel.js';
import { renderSymbolLegend } from '../src/ui/symbol-legend.js';
import { chartImageSvg } from '../src/lib/chart-image.js';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

function block(re) {
  const hit = css.match(re);
  assert.ok(hit, `stylesheet block not found: ${re}`);
  return hit[1];
}
const parseVars = (text) => Object.fromEntries(
  [...text.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]),
);

const rootText = block(/:root\s*\{([^}]*)\}/);
const mediaText = block(/:root:not\(\[data-theme\]\)\s*\{([^}]*)\}/);
const attrText = block(/:root\[data-theme="light"\]\s*\{([^}]*)\}/);
const dark = parseVars(rootText);
const light = { ...dark, ...parseVars(mediaText) };
const lightAttr = { ...dark, ...parseVars(attrText) };

/* ---- colour helpers ---- */
function parseColor(value) {
  const text = String(value).trim();
  let m = text.match(/^#([0-9a-f]{3})$/i);
  if (m) return { r: parseInt(m[1][0] + m[1][0], 16), g: parseInt(m[1][1] + m[1][1], 16), b: parseInt(m[1][2] + m[1][2], 16), a: 1 };
  m = text.match(/^#([0-9a-f]{6})$/i);
  if (m) return { r: parseInt(m[1].slice(0, 2), 16), g: parseInt(m[1].slice(2, 4), 16), b: parseInt(m[1].slice(4, 6), 16), a: 1 };
  m = text.match(/^rgba?\(([^)]+)\)$/i);
  if (m) {
    const p = m[1].split(',').map((x) => Number(x.trim()));
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }
  throw new Error(`cannot read colour: ${text}`);
}
const resolve = (value, vars, depth = 0) => {
  const text = String(value);
  const hit = text.match(/^var\((--[\w-]+)\)$/);
  if (hit && depth < 8 && vars[hit[1]] != null) return resolve(vars[hit[1]], vars, depth + 1);
  return text;
};
const over = (fg, bg) => ({
  r: fg.r * fg.a + bg.r * (1 - fg.a),
  g: fg.g * fg.a + bg.g * (1 - fg.a),
  b: fg.b * fg.a + bg.b * (1 - fg.a),
  a: 1,
});
const luminance = (c) => {
  const ch = [c.r, c.g, c.b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
};
const ratio = (fg, bg) => {
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
};

const TEXT_TOKENS = [
  'ivory', 'body', 'body-soft', 'muted', 'muted-2', 'gold-soft', 'green', 'amber', 'red', 'violet',
  'tone-good', 'tone-mixed', 'tone-hold', 'tone-error', 'asp-fusion', 'asp-easy', 'asp-hard', 'asp-adjust',
];

test('text tokens keep 4.5:1 contrast on every page surface in both themes', () => {
  for (const [name, vars] of [['dark', dark], ['light', light], ['light (stored choice)', lightAttr]]) {
    for (const surface of ['bg', 'bg-2', 'bg-3']) {
      const bg = parseColor(resolve(`var(--${surface})`, vars));
      for (const token of TEXT_TOKENS) {
        const raw = vars[`--${token}`];
        assert.ok(raw, `--${token} is defined in ${name}`);
        const fg = parseColor(resolve(raw, vars));
        const got = ratio(over(fg, bg), bg);
        assert.ok(got >= 4.5, `${name}: --${token} on --${surface} is ${got.toFixed(2)}:1, under 4.5:1`);
      }
    }
  }
});

test('white label on the brand fill keeps 4.5:1 in both themes', () => {
  for (const [name, vars] of [['dark', dark], ['light', light]]) {
    const gold = parseColor(resolve('var(--gold)', vars));
    const white = parseColor(vars['--on-gold']);
    const got = ratio(over(white, gold), gold);
    assert.ok(got >= 4.5, `${name}: --on-gold on --gold is ${got.toFixed(2)}:1`);
  }
});

test('dark gold is never used as a text colour', () => {
  assert.equal(/color:\s*var\(--gold\)/.test(css), false,
    'dark --gold is a fill colour at 3.2:1 on the page; text takes --gold-soft');
  assert.equal(lightAttr['--gold-soft'], lightAttr['--gold'], 'in light mode both text tokens are the same dark teal');
});

test('the type scale has an 11px floor and no literal size below it', () => {
  assert.equal(dark['--text-xs'], '11px');
  const literal = [...css.matchAll(/font-size:\s*([0-9.]+)px/g)].map((m) => Number(m[1]));
  const small = literal.filter((n) => n < 11);
  assert.deepEqual(small, [], `literal font sizes under 11px: ${small.join(', ')}`);
  const scale = ['--text-xs', '--text-sm', '--text-md', '--text-lg', '--text-xl', '--text-2xl']
    .map((k) => parseFloat(dark[k]));
  assert.deepEqual(scale, [...scale].sort((a, b) => a - b), 'the type steps rise in order');
});

test('every glyph component takes its size from the glyph scale', () => {
  for (const key of ['--glyph-xs', '--glyph-sm', '--glyph-md', '--glyph-lg']) {
    assert.match(dark[key], /^\d+px$/, `${key} is a pixel step`);
  }
  const selectors = [
    '.bt .gl', 'table.placements td.glyph', '.aspect-item .g', '.event .medal', '.pb-card .g',
    '.an-sym', '.an-house-glyph', '.an-table .an-sym', '.db-glyph', '.db-rec-glyph',
    '.voc-planet-glyph', '.voc-row-glyph', '.voc-strength-glyph', '.voc-mc-glyph', '.voc-role-glyph',
    '.sl-glyph',
  ];
  for (const selector of selectors) {
    const rule = css.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`));
    assert.ok(rule, `rule for ${selector} exists`);
    assert.match(rule[1], /font-size:\s*var\(--glyph-/, `${selector} uses the glyph scale`);
  }
});

test('the light PWA banner keeps the page ink on the page surface', () => {
  const rule = css.match(/\.pwa-banner\s*\{([^}]*)\}/);
  assert.ok(rule, 'the banner rule exists');
  assert.match(rule[1], /background:\s*var\(--bg-2\)/, 'the banner follows the theme surface');
  assert.match(rule[1], /color:\s*var\(--ivory\)/, 'the banner text follows the theme ink');
  assert.doesNotMatch(rule[1], /rgba\(11,\s*19,\s*20/, 'no fixed dark background behind light-mode ink');
});

test('the wheel has its own palette in both themes and matches the saved-image palette', () => {
  for (const [name, vars] of [['dark', dark], ['light', light], ['light (stored choice)', lightAttr]]) {
    for (const key of Object.keys(WHEEL_DARK_VARS)) {
      assert.ok(vars[key], `${name}: ${key} is defined`);
    }
  }
  const norm = (v) => String(v).toLowerCase().replace(/\s+/g, '');
  for (const [key, value] of Object.entries(WHEEL_DARK_VARS)) {
    assert.equal(norm(dark[key]), norm(value), `${key} in wheel.js matches the dark stylesheet value`);
  }
  assert.notEqual(norm(light['--w-bg']), norm(dark['--w-bg']), 'the light wheel has its own background');
});

test('wheel marks and glyphs keep their contrast in both themes', () => {
  for (const [name, vars] of [['dark', dark], ['light', light]]) {
    const wheelBg = parseColor(resolve('var(--w-bg)', vars));
    for (const token of ['--w-planet', '--w-deg', '--w-house-num', '--w-axis-label', '--w-el-fire', '--w-el-earth', '--w-el-air', '--w-el-water']) {
      const fg = parseColor(resolve(`var(${token})`, vars));
      const got = ratio(over(fg, wheelBg), wheelBg);
      assert.ok(got >= 4.5, `${name}: ${token} on the wheel is ${got.toFixed(2)}:1, under 4.5:1`);
    }
    for (const token of ['--w-asp-fusion', '--w-asp-easy', '--w-asp-hard', '--w-asp-adjust', '--w-axis', '--w-tick-long']) {
      const fg = parseColor(resolve(`var(${token})`, vars));
      const got = ratio(over(fg, wheelBg), wheelBg);
      assert.ok(got >= 3, `${name}: ${token} on the wheel is ${got.toFixed(2)}:1, under 3:1 for a line`);
    }
    const centerBg = parseColor(resolve('var(--w-center-bg)', vars));
    const center = over(centerBg, wheelBg);
    const rising = parseColor(resolve('var(--w-rising)', vars));
    assert.ok(ratio(over(rising, center), center) >= 4.5, `${name}: the rising glyph reads in the centre disc`);
  }
});

test('the wheel takes every colour from the theme, and the saved image carries the dark palette', () => {
  const asc = 195.4;
  const cusps = [0];
  for (let h = 1; h <= 12; h++) cusps[h] = (asc + (h - 1) * 30.1) % 360;
  const natal = {
    asc, mc: 112.1, cusps,
    points: { sun: { lon: 84.2 }, moon: { lon: 250.6 }, mercury: { lon: 68.9 }, Fortune: { lon: 123.4 } },
    placements: [
      { body: 'Sun', lon: 84.2, retro: false },
      { body: 'Moon', lon: 250.6, retro: false },
      { body: 'Fortune', lon: 123.4, retro: false },
    ],
    aspects: [
      { key: 'trine', tone: 'easy', exactness: 0.6, a: 'sun', b: 'moon' },
      { key: 'square', tone: 'hard', exactness: 0.4, a: 'sun', b: 'mercury' },
    ],
  };
  const wheel = renderWheel(natal);
  for (const hex of ['#0b0913', '#f4eee1', '#5FB3AC', 'rgba(255,255,255', 'rgba(255, 255, 255']) {
    assert.equal(wheel.includes(hex), false, `the wheel does not hard-code ${hex}`);
  }
  assert.match(wheel, /var\(--w-bg\)/, 'the wheel background follows the theme');
  assert.match(wheel, /var\(--w-planet\)/, 'planet glyphs follow the theme');
  assert.match(wheel, /⊗/, 'the Part of Fortune glyph is drawn on the wheel');

  const bi = renderBiWheel(natal, natal, []);
  for (const hex of ['#0b0913', '#f4eee1', 'rgba(255,255,255', 'rgba(255, 255, 255']) {
    assert.equal(bi.includes(hex), false, `the bi-wheel does not hard-code ${hex}`);
  }
  assert.match(bi, /var\(--w-bg\)/, 'the bi-wheel background follows the theme');

  const image = chartImageSvg(wheel);
  for (const [key, value] of Object.entries(WHEEL_DARK_VARS)) {
    assert.ok(image.includes(`${key}:${value}`), `the saved image defines ${key}`);
  }
});

test('the Part of Fortune has a glyph, and every chart glyph is in the symbol font subset', () => {
  assert.equal(PLANETS.Fortune.glyph, '⊗', 'Part of Fortune uses the circled times mark');
  const face = css.match(/@font-face\s*\{[^}]*font-family:\s*'Noto Sans Symbols 2'[^}]*unicode-range:\s*([^;]+);/);
  assert.ok(face, 'the symbol font face declares its subset');
  const ranges = face[1].split(',').map((part) => {
    const [a, b] = part.trim().replace(/^U\+/i, '').split('-');
    return [parseInt(a, 16), parseInt(b || a, 16)];
  });
  const covered = (ch) => {
    const cp = ch.codePointAt(0);
    return ranges.some(([a, b]) => cp >= a && cp <= b);
  };
  const glyphs = [
    ...SIGNS.map((s) => s.glyph),
    ...Object.values(PLANETS).map((p) => p.glyph).filter((g) => g && g.length === 1),
    ...ASPECTS.map((a) => a.glyph),
  ];
  for (const glyph of glyphs) {
    assert.ok(covered(glyph), `glyph ${glyph} (U+${glyph.codePointAt(0).toString(16).toUpperCase()}) is in the Noto subset`);
  }
});

test('the symbol legend names every mark on the wheel and matches the chart data', () => {
  const html = renderSymbolLegend();
  assert.match(html, /^<details class="card symbol-legend">/);
  assert.match(html, /<summary>Chart symbols<small>What each mark on the wheel means<\/small><\/summary>/);
  for (const sign of SIGNS) {
    assert.ok(html.includes(`>${sign.glyph}<`) && html.includes(`>${sign.name}<`), `${sign.name} is in the legend`);
  }
  for (const [key, planet] of Object.entries(PLANETS)) {
    if (!planet.glyph) continue;
    if (planet.glyph.length === 1) {
      assert.ok(html.includes(`>${planet.glyph}<`), `${key} glyph is in the legend`);
    }
    if (key === 'Ascendant' || key === 'Midheaven') continue;
    assert.ok(html.includes(`>${bodyName(key)}<`), `${bodyName(key)} is named in the legend`);
  }
  assert.match(html, /<b>ASC<\/b> marks the Ascendant and <b>MC<\/b> the Midheaven/, 'the angle labels are named');
  for (const asp of ASPECTS) {
    assert.ok(html.includes(`>${asp.name}<`), `${asp.name} is named in the legend`);
  }
  assert.match(html, /<b>Rx<\/b> means retrograde/);
  assert.match(html, /aria-hidden="true"/, 'decorative glyphs are hidden from screen readers');
  assert.equal(/[\u2014\u2013\u2026\u00b7]/.test(html), false, 'the legend uses plain punctuation');
});
