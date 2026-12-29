import { SIGNS, PLANETS } from '../data/content.js';
import { norm360 } from '../astro/astronomy.js';

const TAU = Math.PI * 2;
const D2R = Math.PI / 180;

/* Zodiac and planet code points default to emoji presentation, which paints
   them as colored tiles in some fonts. The text selector pins them to the
   symbol font, on screen and in the saved image alike. */
const glyph = (g) => `${g}\uFE0E`;

/* The wheel is drawn in the page, so every mark takes its colour from a
   --w-* custom property in styles.css. The same wheel flips to dark marks on
   a paper background in light mode. A saved image is a standalone SVG with no
   page around it, so the dark defaults live here as data and chart-image.js
   writes them into the file. tests/design-system.test.mjs keeps the two in
   step with styles.css. */
export const WHEEL_DARK_VARS = {
  '--w-bg': '#0b0913',
  '--w-line': 'rgba(255, 255, 255, 0.24)',
  '--w-line-inner': 'rgba(255, 255, 255, 0.18)',
  '--w-grid': 'rgba(255, 255, 255, 0.14)',
  '--w-ring': 'rgba(255, 255, 255, 0.07)',
  '--w-tick': 'rgba(255, 255, 255, 0.20)',
  '--w-tick-long': 'rgba(255, 255, 255, 0.40)',
  '--w-house': 'rgba(255, 255, 255, 0.22)',
  '--w-house-angle': 'rgba(255, 255, 255, 0.12)',
  '--w-house-num': '#a8bcbb',
  '--w-axis': 'rgba(95, 179, 172, 0.70)',
  '--w-axis-soft': 'rgba(95, 179, 172, 0.40)',
  '--w-axis-label': '#e2b455',
  '--w-mark': 'rgba(232, 213, 168, 0.65)',
  '--w-planet': '#f4eee1',
  '--w-name': '#f4eee1',
  '--w-deg': '#c1d7d6',
  '--w-retro': '#f0b2b2',
  '--w-center-bg': 'rgba(9, 7, 15, 0.86)',
  '--w-center-line': 'rgba(95, 179, 172, 0.45)',
  '--w-rising': '#5FB3AC',
  '--w-rising-label': '#a8bcbb',
  '--w-asp-fusion': '#e8d6a8',
  '--w-asp-easy': '#6fc9a3',
  '--w-asp-hard': '#e0836a',
  '--w-asp-adjust': '#a99cc4',
  '--w-el-fire': '#e08a63',
  '--w-el-earth': '#8fae7a',
  '--w-el-air': '#7fa8d8',
  '--w-el-water': '#8a7fc4',
};

const SYMBOL_FONT = 'Noto Sans Symbols 2, Segoe UI Symbol, Apple Symbols, DejaVu Sans, sans-serif';
const TEXT_FONT = 'Inter, sans-serif';

function polar(cx, cy, r, angleDeg) {
  const a = angleDeg * D2R;
  return [cx + r * Math.cos(a), cy - r * Math.sin(a)];
}

/** Zodiac longitude -> screen angle (Ascendant at 9 o'clock, zodiac counter-clockwise). */
function angleOf(natal, lon) {
  return 180 + (norm360(lon) - natal.asc);
}

function arcPath(cx, cy, r1, r2, a1, a2) {
  const [x1, y1] = polar(cx, cy, r2, a1);
  const [x2, y2] = polar(cx, cy, r2, a2);
  const [x3, y3] = polar(cx, cy, r1, a2);
  const [x4, y4] = polar(cx, cy, r1, a1);
  const large = Math.abs(a2 - a1) > 180 ? 1 : 0;
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r2} ${r2} 0 ${large} 0 ${x2.toFixed(2)} ${y2.toFixed(2)}
          L ${x3.toFixed(2)} ${y3.toFixed(2)} A ${r1} ${r1} 0 ${large} 1 ${x4.toFixed(2)} ${y4.toFixed(2)} Z`;
}

const ASPECT_STROKE = {
  fusion: 'var(--w-asp-fusion)',
  easy: 'var(--w-asp-easy)',
  hard: 'var(--w-asp-hard)',
  adjust: 'var(--w-asp-adjust)',
};

export function renderWheel(natal) {
  const SIZE = 660;
  const C = SIZE / 2;
  const R = {
    outer: 306,
    zodiacOuter: 300,
    zodiacInner: 244,
    houseRing: 228,
    houseNum: 212,
    planet: 184,
    planetDeg: 161,
    aspect: 136,
  };

  let s = '';
  s += `<svg viewBox="0 0 ${SIZE} ${SIZE}" role="img" aria-label="Natal chart wheel"><title>Natal chart wheel</title>
    <circle cx="${C}" cy="${C}" r="${R.zodiacOuter}" style="fill:var(--w-bg);stroke:var(--w-line)" stroke-width="0.8" />
    <circle cx="${C}" cy="${C}" r="${R.zodiacInner}" fill="none" stroke="currentColor" style="stroke:var(--w-line-inner)" stroke-width="0.8" />
    <circle cx="${C}" cy="${C}" r="${R.houseRing}" fill="none" stroke="currentColor" style="stroke:var(--w-grid)" stroke-width="0.8" />
    <circle cx="${C}" cy="${C}" r="${R.aspect}" fill="none" stroke="currentColor" style="stroke:var(--w-line-inner)" stroke-width="0.7" />
  `;

  /* zodiac band */
  for (let i = 0; i < 12; i++) {
    const startLon = i * 30;
    const a1 = angleOf(natal, startLon);
    const a2 = angleOf(natal, startLon + 30);
    const color = `var(--w-el-${SIGNS[i].element})`;
    s += `<path d="${arcPath(C, C, R.zodiacInner, R.zodiacOuter, a2, a1)}" fill="none" stroke="currentColor" style="stroke:${color}" stroke-width="0.6" />`;
    const mid = angleOf(natal, startLon + 15);
    const [gx, gy] = polar(C, C, (R.zodiacInner + R.zodiacOuter) / 2, mid);
    s += `<text x="${gx.toFixed(1)}" y="${(gy + 7).toFixed(1)}" text-anchor="middle" font-size="11" style="fill:${color};font-weight:700;font-weight:bold" font-weight="bold" font-family="${TEXT_FONT}">${SIGNS[i].name}</text>`;
  }

  /* degree ticks: 5 and 30 degrees only */
  for (let d = 0; d < 360; d += 5) {
    const a = angleOf(natal, d);
    const long = d % 30 === 0;
    const r1 = R.zodiacInner;
    const r2 = R.zodiacInner - (long ? 9 : 5);
    const [x1, y1] = polar(C, C, r1, a);
    const [x2, y2] = polar(C, C, r2, a);
    s += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" style="stroke:${long ? 'var(--w-tick-long)' : 'var(--w-tick)'}" stroke-width="${long ? 0.9 : 0.6}" />`;
  }

  /* angles (ASC / MC / DSC / IC) */
  const axes = [
    { lon: natal.asc, label: 'ASC', strong: true },
    { lon: natal.asc + 180, label: 'DSC', strong: false },
    { lon: natal.mc, label: 'MC', strong: true },
    { lon: natal.mc + 180, label: 'IC', strong: false },
  ];
  for (const ax of axes) {
    const a = angleOf(natal, ax.lon);
    const [x1, y1] = polar(C, C, 52, a);
    const [x2, y2] = polar(C, C, R.houseRing, a);
    s += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" style="stroke:${ax.strong ? 'var(--w-axis)' : 'var(--w-axis-soft)'}" stroke-width="${ax.strong ? 1.1 : 0.7}" stroke-dasharray="${ax.strong ? '' : '4 4'}" />`;
    const [lx, ly] = polar(C, C, R.houseRing + 14, a);
    s += `<text x="${lx.toFixed(1)}" y="${(ly + 3.5).toFixed(1)}" text-anchor="middle" font-size="11" letter-spacing="1.2" style="fill:var(--w-axis-label)" font-family="${TEXT_FONT}">${ax.label}</text>`;
  }

  /* house cusps */
  for (let h = 1; h <= 12; h++) {
    const cuspLon = natal.cusps[h];
    const a = angleOf(natal, cuspLon);
    const isAngle = h % 3 === 1;
    const [x1, y1] = polar(C, C, R.aspect, a);
    const [x2, y2] = polar(C, C, R.houseRing, a);
    s += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" style="stroke:${isAngle ? 'var(--w-house-angle)' : 'var(--w-house)'}" stroke-width="${isAngle ? 0.6 : 0.9}" stroke-dasharray="${isAngle ? '' : '3 4'}" />`;
    const nextLon = natal.cusps[h === 12 ? 1 : h + 1];
    let span = norm360(nextLon - cuspLon);
    if (span > 180) span = norm360(nextLon + 360 - cuspLon);
    const midA = angleOf(natal, cuspLon + span / 2);
    const [hx, hy] = polar(C, C, R.houseNum, midA);
    s += `<text x="${hx.toFixed(1)}" y="${(hy + 4).toFixed(1)}" text-anchor="middle" font-size="11" letter-spacing="0.4" style="fill:var(--w-house-num)" font-family="${TEXT_FONT}">${h}</text>`;
  }

  /* aspect lines */
  const pointLon = (body) => natal.points[body]?.lon;

  for (const asp of natal.aspects) {
    if (!['conjunction', 'opposition', 'trine', 'square', 'sextile'].includes(asp.key)) continue;
    const la = pointLon(asp.a), lb = pointLon(asp.b);
    if (la == null || lb == null) continue;
    const a1 = angleOf(natal, la), a2 = angleOf(natal, lb);
    const [x1, y1] = polar(C, C, R.aspect, a1);
    const [x2, y2] = polar(C, C, R.aspect, a2);
    const col = ASPECT_STROKE[asp.tone] || ASPECT_STROKE.fusion;
    const op = 0.4 + asp.exactness * 0.5;
    const dash = asp.key === 'conjunction' || asp.key === 'trine' ? '' : (asp.key === 'square' || asp.key === 'opposition' ? '5 4' : '2 3');
    const width = asp.exactness >= 0.7 ? 2.0 : 1.5;
    s += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" style="stroke:${col}" stroke-opacity="${op.toFixed(2)}" stroke-width="${width}" ${dash ? `stroke-dasharray="${dash}"` : ''} />`;
  }

  s += `<circle cx="${C}" cy="${C}" r="${R.planet}" fill="none" stroke="currentColor" style="stroke:var(--w-ring)" stroke-width="0.7" />`;

  /* planets with collision spread */
  const items = natal.placements.map((p) => ({ ...p, ang: angleOf(natal, p.lon) }));
  items.sort((a, b) => a.ang - b.ang);
  const minSep = 12.5;
  for (let iter = 0; iter < 60; iter++) {
    let moved = false;
    for (let i = 0; i < items.length; i++) {
      const a = items[i];
      const b = items[(i + 1) % items.length];
      let gap = b.ang - a.ang;
      if (i === items.length - 1) gap += 360;
      if (gap < minSep) {
        const push = (minSep - gap) / 2;
        a.ang -= push;
        b.ang += push;
        moved = true;
      }
    }
    if (!moved) break;
  }

  for (const p of items) {
    const [gx, gy] = polar(C, C, R.planet, p.ang);
    const [dx, dy] = polar(C, C, R.planetDeg, p.ang);
    const [t1x, t1y] = polar(C, C, R.zodiacInner - 9, angleOf(natal, p.lon));
    const [t2x, t2y] = polar(C, C, R.zodiacInner - 16, angleOf(natal, p.lon));
    s += `<line x1="${t1x.toFixed(1)}" y1="${t1y.toFixed(1)}" x2="${t2x.toFixed(1)}" y2="${t2y.toFixed(1)}" style="stroke:var(--w-mark)" stroke-width="1" />`;
    s += `<text x="${gx.toFixed(1)}" y="${(gy + 7).toFixed(1)}" text-anchor="middle" font-size="24" font-weight="bold" style="fill:var(--w-planet);font-weight:700;font-weight:bold" font-family="${SYMBOL_FONT}">${glyph(PLANETS[p.body]?.glyph ?? '')}</text>`;
    const degTxt = `${Math.floor(p.lon % 30)}°`;
    s += `<text class="wdeg" x="${dx.toFixed(1)}" y="${(dy + 3.5).toFixed(1)}" text-anchor="middle" font-size="11" letter-spacing="0.2" style="fill:var(--w-deg)" font-family="${TEXT_FONT}">${degTxt}${p.retro ? `<tspan font-size="9" style="fill:var(--w-retro)" dx="2">Rx</tspan>` : ''}</text>`;
  }

  /* centre */
  const rising = SIGNS[natal.asc / 30 | 0];
  s += `<circle cx="${C}" cy="${C}" r="36" style="fill:var(--w-center-bg);stroke:var(--w-center-line)" stroke-width="0.8" />`;
  s += `<text x="${C}" y="${C + 1}" text-anchor="middle" font-size="9" font-weight="bold" style="fill:var(--w-rising);font-weight:700;font-weight:bold" font-family="${TEXT_FONT}">${rising.name}</text>`;
  s += `<text x="${C}" y="${C + 19}" text-anchor="middle" font-size="9" letter-spacing="1.6" style="fill:var(--w-rising-label)" font-family="${TEXT_FONT}">RISING</text>`;

  s += `</svg>`;
  return s;
}

/** Small moon disc showing the current phase. A flat two-tone disc: no sheen. */
export function moonDisc(angleDeg, illum) {
  const p = ((angleDeg % 360) + 360) % 360;
  const waxing = p < 180;
  const k = Math.max(0, Math.min(1, illum));
  const rx = Math.max(0.01, 50 * Math.abs(Math.cos((p * Math.PI) / 180)));
  // outer limb on the lit side, then the terminator ellipse back to the top
  const outerSweep = waxing ? 1 : 0;
  const termSweep = waxing ? (k > 0.5 ? 1 : 0) : (k > 0.5 ? 0 : 1);
  // At full illumination the terminator ellipse collapses onto the limb, and two
  // arcs with the same sweep retrace the same half of the disc. Draw the whole face.
  const full = rx >= 49.5 && k >= 0.9;
  const d = `M 50 0 A 50 50 0 0 ${outerSweep} 50 100 A ${rx.toFixed(2)} 50 0 0 ${termSweep} 50 0 Z`;
  return `<svg viewBox="0 0 100 100" width="100%" height="100%" aria-hidden="true">
    <circle cx="50" cy="50" r="50" fill="#171226" />
    ${full ? `<circle cx="50" cy="50" r="50" fill="#e6dcc2" />` : `<path d="${d}" fill="#e6dcc2" />`}
    <circle cx="50" cy="50" r="50" fill="none" stroke="rgba(232,213,168,0.22)" stroke-width="0.8" />
  </svg>`;
}


export function renderBiWheel(natalA, natalB, aspects = []) {
  const SIZE = 660;
  const C = SIZE / 2;
  const R = {
    outerZodiac: 300,
    outerPlanet: 272,
    innerZodiacOuter: 244,
    innerZodiacInner: 188,
    innerPlanet: 160,
    aspect: 136,
  };
  const ang = (lon) => 180 + (norm360(lon) - natalA.asc);

  let s = '';
  s += `<svg viewBox="0 0 ${SIZE} ${SIZE}" role="img" aria-label="Synastry bi-wheel"><title>Synastry bi-wheel</title>`;
  s += `<circle cx="${C}" cy="${C}" r="${R.outerZodiac}" style="fill:var(--w-bg);stroke:var(--w-line)" stroke-width="0.8" />`;
  s += `<circle cx="${C}" cy="${C}" r="${R.innerZodiacOuter}" fill="none" stroke="currentColor" style="stroke:var(--w-line-inner)" stroke-width="0.8" />`;
  s += `<circle cx="${C}" cy="${C}" r="${R.innerZodiacInner}" fill="none" stroke="currentColor" style="stroke:var(--w-grid)" stroke-width="0.8" />`;

  for (let i = 0; i < 12; i++) {
    const startLon = i * 30;
    const a1 = ang(startLon);
    const a2 = ang(startLon + 30);
    s += `<path d="${arcPath(C, C, R.innerZodiacInner, R.outerZodiac, a2, a1)}" fill="none" stroke="currentColor" style="stroke:var(--w-line-inner)" stroke-width="0.6" />`;
  }

  if (!natalA.approx && natalA.cusps) {
    for (let h = 1; h <= 12; h++) {
      const cuspLon = natalA.cusps[h];
      const a = ang(cuspLon);
      const [x1, y1] = polar(C, C, R.innerZodiacInner, a);
      const [x2, y2] = polar(C, C, R.innerPlanet - 8, a);
      s += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" style="stroke:var(--w-house)" stroke-width="0.7" />`;
    }
  }

  for (const asp of aspects) {
    const la = natalA.points?.[asp.a]?.lon;
    const lb = natalB.points?.[asp.b]?.lon;
    if (la == null || lb == null) continue;
    const a1 = ang(la), a2 = ang(lb);
    const [x1, y1] = polar(C, C, R.innerPlanet, a1);
    const [x2, y2] = polar(C, C, R.outerPlanet, a2);
    s += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" style="stroke:var(--w-axis-soft)" stroke-width="0.8" />`;
  }

  for (const p of (natalA.placements || [])) {
    const [gx, gy] = polar(C, C, R.innerPlanet, ang(p.lon));
    s += `<text x="${gx.toFixed(1)}" y="${(gy + 7).toFixed(1)}" text-anchor="middle" font-size="17" font-weight="bold" style="fill:var(--w-name);font-weight:700;font-weight:bold" font-family="${TEXT_FONT}">${p.body}</text>`;
  }
  for (const p of (natalB.placements || [])) {
    const [gx, gy] = polar(C, C, R.outerPlanet, ang(p.lon));
    s += `<text x="${gx.toFixed(1)}" y="${(gy + 7).toFixed(1)}" text-anchor="middle" font-size="17" font-weight="bold" style="fill:var(--w-name);font-weight:700;font-weight:bold" font-family="${TEXT_FONT}">${p.body}</text>`;
  }

  s += `</svg>`;
  return s;
}

export const renderSynastryWheel = renderBiWheel;
