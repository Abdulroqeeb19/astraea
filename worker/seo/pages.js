/**
 * The public, server-rendered pages.
 *
 * Each builder returns a page object; `serveSeo` in ../seo/index.js turns it
 * into a document. All astronomy is computed per request from the same modules
 * the app uses, so a page cannot drift from the app.
 *
 * House statements use whole-sign houses counted from the reader's Sun sign,
 * which is the convention a sign horoscope needs. The app itself uses Placidus
 * houses for an actual chart, and the pages say so where it matters.
 */
import { SIGN_KEYS, signPath, siteAt } from './config.js';
import {
  layout, esc, keyFacts, answer, faqBlock, appSchema, faqSchema, articleSchema, datasetSchema,
} from './render.js';
import {
  snapshot, week, monthOf, degreeLabel, signOf, solarHouse, BODY_LIST, dayLabel, stations,
  retrogradeDurations, moonTiming, lunationsBetween, retrogradeHistory,
} from './sky.js';
import { instantStamp } from '../../src/astro/lunar.js';
import { ACCURACY } from '../../src/data/accuracy.js';
import { CONTENT_STAMP, REVIEWED_LABEL } from '../../src/data/content-stamp.js';
import { SIGNS, PLANETS, bodyName } from '../../src/data/content.js';
import { SIGN_COPY, HOUSE_THEME, SIGN_RULER } from './signs.js';
import { reduce, NUMBERS } from '../../src/astro/numerology.js';
import { buildNatalChart as castNatalChart } from '../../src/astro/chart.js';

const UPDATED = CONTENT_STAMP.reviewed;

/* One statement of how fresh a page is, used on the editorial, ephemeris and
   horoscope pages so they cannot describe caching differently. */
const CACHING_LINE = 'Caching: the public pages compute one sky snapshot at 12:00 UTC and cache it for that UTC day; the app recomputes the sky in your browser when you open or reload it.';

const ASPECTS = [
  { name: 'conjunction', angle: 0, glyph: '\u260c', tone: 'fuses' },
  { name: 'sextile', angle: 60, glyph: '\u26b9', tone: 'cooperates' },
  { name: 'square', angle: 90, glyph: '\u25a1', tone: 'friction' },
  { name: 'trine', angle: 120, glyph: '\u25b3', tone: 'flows' },
  { name: 'opposition', angle: 180, glyph: '\u260d', tone: 'balances against' },
];

/** A, B and C. Used wherever a list of bodies ends up in a sentence. */
const listOf = (items) => (items.length <= 1
  ? items.join('')
  : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

const clockUtc = (d) => `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`;

/** The Moon's sign at both ends of the UTC day, and any ingress in between. */
function moonDayPath(sky) {
  const start = SIGNS[sky.moonSignStart].name;
  if (!sky.dayIngresses.length) return `The Moon is in ${start} at both ends of the UTC day.`;
  const moves = sky.dayIngresses
    .map((i) => `enters ${SIGNS[i.sign].name} at ${clockUtc(i.at)}`)
    .join(' and ');
  return `The Moon is in ${start} at 00:00 UTC, ${moves}, and is in ${SIGNS[sky.moonSignEnd].name} at 23:59 UTC`;
}

const diff = (a, b) => {
  const d = Math.abs(((a - b) % 360 + 360) % 360);
  return d > 180 ? 360 - d : d;
};

/** Transiting aspects among the moving planets, exact or near, right now. */
function currentAspects(pos, orb = 3) {
  const out = [];
  for (let i = 0; i < BODY_LIST.length; i += 1) {
    for (let j = i + 1; j < BODY_LIST.length; j += 1) {
      const a = pos[BODY_LIST[i]];
      const b = pos[BODY_LIST[j]];
      for (const asp of ASPECTS) {
        const gap = Math.abs(diff(a.lon, b.lon) - asp.angle);
        if (gap <= orb) {
          out.push({ a: BODY_LIST[i], b: BODY_LIST[j], asp, orb: gap });
        }
      }
    }
  }
  return out.sort((x, y) => x.orb - y.orb).slice(0, 12);
}

const retroSentence = (sky) => (sky.retro.length
  ? `${sky.retro.length} ${sky.retro.length === 1 ? 'planet is' : 'planets are'} retrograde (${sky.retro.join(', ')})`
  : 'no planet is retrograde');

const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

function bodyRow(body, pos, house) {
  const p = pos[body];
  return `<tr>
    <td><span class="glyph">${PLANETS[body] ? PLANETS[body].glyph : ''}</span> ${esc(bodyName(body))}${p.retro ? '<span class="rx">Rx</span>' : ''}</td>
    <td class="num">${degreeLabel(p.lon)} ${esc(signOf(p.lon).name)}</td>
    ${house ? `<td>${house}</td><td>${esc(HOUSE_THEME[house - 1])}</td>` : ''}
    <td class="num">${p.speed >= 0 ? '+' : ''}${p.speed.toFixed(2)}\u00b0</td>
  </tr>`;
}

/* ------------------------------------------------------------------ */
/* hub                                                                 */
/* ------------------------------------------------------------------ */
function buildHub(site) {
  const sky = snapshot();
  const moon = signOf(sky.pos.Moon.lon);
  const sun = signOf(sky.pos.Sun.lon);
  const t = 'Astrology, Explained With Real Ephemeris Data';
  const d = 'What a natal chart actually is, how the current sky is calculated, and which parts of astrology Astraea computes instead of copying.';
  return {
    path: '/astrology', title: 'Astrology, Explained With Real Ephemeris Data | Astraea', description: d,
    jsonLd: [appSchema(site), faqSchema(FAQ_HUB)],
    trail: [{ label: 'Astraea', path: '/astrology' }, { label: 'Astrology' }],
    body: `
<p class="eyebrow">Start here</p>
<h1>${t}</h1>
<p class="lede">Astraea does one thing carefully: it computes where the planets actually were, or are, and reads that against a birth moment. No horoscope text is bought in. Every number below is calculated when the page is requested.</p>

${keyFacts('Key facts', [
    `Right now the Sun is in ${sun.name} at ${degreeLabel(sky.pos.Sun.lon)} and the Moon is in ${moon.name} at ${degreeLabel(sky.pos.Moon.lon)}, ${Math.round(sky.illumination * 100)}% illuminated.`,
    'A natal chart is a map of planetary longitudes for one instant and place, not a forecast.',
    'Longitudes are apparent geocentric, in the tropical zodiac. Houses are Placidus, with an automatic Porphyry fallback above the polar circle.',
    'Charts are calculated in the browser. A birth chart never reaches the server.',
    'Numerology is Pythagorean, from the name and birth date, with master numbers 11, 22 and 33 kept unreduced.',
    'Astrology here is for entertainment and reflection. It gives no medical, financial or predictive guarantees.',
  ])}

<h2>What is actually computed</h2>
${answer('Astraea computes planetary positions from an ephemeris library, places them in signs and houses, measures the angles between them, and scores a day from the transits to the chart you cast. The written readings explain those numbers. The numbers are never generated as text.')}
<p>The app uses <a href="/methodology">astronomy-engine</a> for positions and the Swiss Ephemeris only as an independent check on accuracy. That check is a test in the repository, run on every change: six instants, ten planets, the Ascendant, the Midheaven and twelve house cusps. The measured disagreement is under 20 arcseconds for the planets and under 10 for the angles.</p>
<p>What the app does not do: it does not call an AI to invent a horoscope, it does not store a birth chart on a server, and it does not claim to know what will happen to you.</p>

<h2>The three things people come for</h2>
<div class="grid g3">
  <a class="tile" href="/natal-chart"><b>Natal chart</b><span>Cast one from a birth date, time and place, or read the worked example first.</span></a>
  <a class="tile" href="/horoscope"><b>Horoscope</b><span>Twelve sign readings generated from today's positions, not written last year.</span></a>
  <a class="tile" href="/ephemeris"><b>Ephemeris</b><span>Exact longitudes, speeds and retrograde states for all ten planets.</span></a>
  <a class="tile" href="/forecast"><b>Current sky</b><span>The aspects in force now and the Moon's path through the week.</span></a>
  <a class="tile" href="/numerology"><b>Numerology</b><span>Life path, expression and personal year from your own name and date.</span></a>
  <a class="tile" href="/daily-digest"><b>Daily email</b><span>One message a day with the colour of the day and the reason for it.</span></a>
</div>

<h2>Which planets, which signs</h2>
<p>The ten bodies are the Sun, Moon, Mercury, Venus, Mars, Jupiter, Saturn, Uranus, Neptune and Pluto. The app also computes Chiron, Lilith and the mean lunar nodes, and draws the Part of Fortune by sect. Longitudes are measured along the ecliptic from the vernal equinox, which is what the tropical zodiac indexes against.</p>
<div class="grid g4">
${SIGN_KEYS.map((key, i) => {
    const s = SIGNS[i];
    return `<a class="tile" href="${signPath(key)}"><b><span class="glyph">${s.glyph}</span> ${s.name}</b><span>${esc(s.keyword)} | ${s.element} | ${s.modality}</span></a>`;
  }).join('')}
</div>

<h2>If you have five minutes</h2>
<p>Open <a href="/natal-chart">the natal chart page</a>, read the worked example, then cast your own. The chart is calculated on your device and saved in this browser only. If a reading on this site and a number in the app ever disagree, the app is the source of truth and the number is the bug.</p>

${faqBlock(FAQ_HUB)}
`,
  };
}

const FAQ_HUB = [
    {
      q: 'Is Astraea free?',
      a: 'Reading the natal chart, calendar, sky events, playbook, numbers and journal is free and needs no account. Four views are paid one time each per chart (detailed analysis, money and work, electional search, and the risk calendar); the live price is always shown in the app before anything is charged.',
    },
    {
      q: 'Where do the planetary positions come from?',
      a: 'From astronomy-engine, an open ephemeris library, computed in your browser. The repository also compares the output against the Swiss Ephemeris at six reference instants, and the measured difference is under 20 arcseconds for the planets.',
    },
    {
      q: 'Does astrology here predict the future?',
      a: 'No. The calendar scores conditions for a day and names reasons; it does not say what will happen. Electional search ranks moments for an activity you choose. Both are presented as timing and reflection tools, and neither gives medical, legal or financial advice.',
    },
    {
      q: 'Do you keep my birth data?',
      a: 'Not for a chart. The birth date, time and place are calculated and stored in your own browser. Only the optional email digest sends a profile to the server, and only after you confirm the address.',
    },
    {
      q: 'What is the difference between a natal chart and a horoscope?',
      a: 'A natal chart is fixed: the sky at your birth, with houses set by your birth time and place. A horoscope page here is that same sky measured against today, which is why the twelve signs get different readings from identical positions.',
    },
];

/* ------------------------------------------------------------------ */
/* natal chart tool                                                    */
/* ------------------------------------------------------------------ */
const EXAMPLE = {
  name: 'Alex Rivera',
  dateUTC: new Date(Date.UTC(1990, 5, 15, 18, 32)),
  lat: 40.7128,
  lon: -74.006,
  offset: -4,
  place: 'New York, NY',
  houseSystem: 'placidus',
};

function exampleChart() {
  try {
    return castNatalChart(EXAMPLE);
  } catch (err) {
    console.error('example chart failed', err.message);
    return null;
  }
}

function buildNatalChart(site) {
  const natal = exampleChart();
  const big = natal ? ['Sun', 'Moon'].map((b) => natal.placements.find((p) => p.body === b)) : [];
  const asc = natal ? natal.asc : null;
  const ascSign = natal ? signOf(asc) : null;
  const d = 'Cast a tropical natal chart from a birth date, time and place: placements, houses and aspects. Read a worked example chart before entering anything.';
  return {
    path: '/natal-chart',
    title: 'Free Natal Chart Calculator | Astraea',
    description: d,
    jsonLd: [appSchema(site), faqSchema(FAQ_NATAL)],
    trail: [{ label: 'Astraea', path: '/astrology' }, { label: 'Natal chart' }],
    body: `
<p class="eyebrow">Tool</p>
<h1>Natal chart calculator</h1>
<p class="lede">Enter a birth date, a local birth time and a birthplace. Astraea calculates the chart in your browser and shows the wheel, the placements, the houses and every aspect, with nothing to sign up for.</p>

<div class="cta">
  <a class="btn" href="/">Cast your chart</a>
  <a class="btn ghost" href="/natal-chart/how-to-read-your-birth-chart">How to read it</a>
</div>
<p class="small muted">The form takes three fields: date, time, place. Place search fills the timezone and coordinates for you, and a birth time you do not know can be cast for noon, in which case the angles are labelled approximate.</p>

${keyFacts('Key facts', [
    'A natal chart needs a date, a local time and a place. The place sets both coordinates and the timezone in force at that date.',
    'A tropical chart uses the position of the Sun at the March equinox as zero degrees of Aries, so signs no longer line up with the constellations.',
    'Houses are Placidus by default, whole sign is one tap away, and the app falls back to Porphyry above the polar circle where Placidus has no solution.',
    'An unknown birth time can be cast for 12:00 local. Signs, aspects and the calendar stay usable; the Ascendant and cusps are marked approximate.',
    'Nothing about the chart is uploaded. It is stored in this browser and nowhere else.',
  ])}

<h2>What does a natal chart calculator do?</h2>
${answer('It converts a local birth moment to a single instant in universal time, computes the ecliptic longitude of each planet at that instant, and rotates that sky onto the horizon of the birthplace. The result is a fixed map: planets in signs, planets in houses, and the angles between them.')}
<p>The arithmetic has three parts. First, the local clock time is converted using the offset the birthplace actually used on that date, which is not always the offset it uses now. Second, the planets are computed for that instant. Third, sidereal time and latitude are used to find the Ascendant and the twelve cusps. Get the first step wrong by an hour and the Ascendant moves about fifteen degrees on average, though the true rate varies with latitude and with the sign rising. That is why Astraea asks for a place rather than a timezone.</p>

<h2>A worked example you can check</h2>
<p>Alex Rivera, 15 June 1990, 14:32 in New York. This is the sample chart the app opens with, calculated here on the server with the same code.</p>
${natal ? `
<div class="grid g3" style="margin:18px 0">
  <div class="card"><div class="eyebrow">Sun</div><div style="font-family:var(--serif);font-size:24px;color:var(--ink)">${SIGNS[big[0].sign].glyph} ${SIGNS[big[0].sign].name}</div><div class="small muted">${degreeLabel(big[0].lon)} | ${ordinal(big[0].house)} house</div></div>
  <div class="card"><div class="eyebrow">Moon</div><div style="font-family:var(--serif);font-size:24px;color:var(--ink)">${SIGNS[big[1].sign].glyph} ${SIGNS[big[1].sign].name}</div><div class="small muted">${degreeLabel(big[1].lon)} | ${ordinal(big[1].house)} house</div></div>
  <div class="card"><div class="eyebrow">Ascendant</div><div style="font-family:var(--serif);font-size:24px;color:var(--ink)">${ascSign.glyph} ${ascSign.name}</div><div class="small muted">${degreeLabel(asc)} | chart ruler ${esc(natal.chartRuler)}</div></div>
</div>
<div class="card scroll">
<table>
  <caption>Every placement in the example chart. Positions are tropical, apparent geocentric; houses are Placidus.</caption>
  <thead><tr><th>Body</th><th class="num">Position</th><th class="num">House</th><th class="num">Daily speed</th></tr></thead>
  <tbody>${natal.placements.map((p) => `<tr>
    <td><span class="glyph">${PLANETS[p.body] ? PLANETS[p.body].glyph : ''}</span> ${esc(bodyName(p.body))}${p.retro ? '<span class="rx">Rx</span>' : ''}</td>
    <td class="num">${degreeLabel(p.lon)} ${esc(SIGNS[p.sign].name)}</td>
    <td class="num">${p.house}</td>
    <td class="num">${p.speed === undefined ? '-' : `${p.speed >= 0 ? '+' : ''}${Number(p.speed).toFixed(2)}\u00b0`}</td>
  </tr>`).join('')}</tbody>
</table>
</div>
<p class="small muted">${natal.aspects.length} aspects within orb. The app shows each one with its exact orb, its glyph and a reading of the gift and the cost.</p>
` : '<p class="notice">The example chart could not be calculated in this request. The app still casts charts normally.</p>'}

<h2>What the calculator gives you</h2>
<div class="grid g2">
  <div class="card"><h3 style="margin-top:0">The chart itself</h3><p class="small">A wheel with signs, houses and aspect lines, plus a table of every body with its degree, minute, house, retrograde flag and dignity. A text table is available for anyone who cannot use the wheel.</p></div>
  <div class="card"><h3 style="margin-top:0">The reading</h3><p class="small">The big three, the chart ruler, element and modality balance, and a one-line reading for each placement. Deeper analysis is a one-time unlock, per chart.</p></div>
  <div class="card"><h3 style="margin-top:0">The calendar</h3><p class="small">The same chart scored against every day for months ahead: transits, lunar phase, void-of-course time and retrogrades, with the reasons shown.</p></div>
  <div class="card"><h3 style="margin-top:0">The timing search</h3><p class="small">Choose an activity and a date range, and Astraea ranks the candidate moments from the chart of each moment.</p></div>
</div>

<h2>Accuracy, stated plainly</h2>
<p>Positions are apparent geocentric longitudes in the tropical zodiac. Compared with the Swiss Ephemeris at six instants between J2000 and 2026, the disagreement is under 20 arcseconds for the ten planets and under 10 arcseconds for the Ascendant, Midheaven and cusps. The tolerances and the reference values are in the repository, and the comparison runs in the test suite. <a href="/methodology">The methodology page</a> has the detail.</p>

${faqBlock(FAQ_NATAL, 'Natal chart questions')}
`,
  };
}

const FAQ_NATAL = [
  {
    q: 'What do I need to calculate a natal chart?',
    a: 'A birth date, the local clock time at birth, and the city or town. The place matters because it fixes the timezone offset in force that day and the latitude used for the Ascendant and house cusps.',
  },
  {
    q: 'What if I do not know my birth time?',
    a: 'Cast it for noon. The Sun, Moon and planets keep their signs on most days and the aspects stay valid. The Ascendant, Midheaven and house cusps are marked approximate, and the app says so wherever they appear.',
  },
  {
    q: 'Is the calculator free?',
    a: 'Yes. The chart, the calendar, the sky events, the playbook, the numbers and the journal are free and need no account. Four deeper views are paid one time each per chart, and the live price is shown before any checkout opens.',
  },
  {
    q: 'Does the birth data leave my browser?',
    a: 'No. The chart is computed on your device and saved in this browser. Sharing saves a picture of the wheel on your device, with no name, date or place printed on it, and no birth details are ever put into a URL.',
  },
  {
    q: 'Which house system does it use?',
    a: 'Placidus by default, with whole sign available. Above the polar circle, where Placidus has no solution for some latitudes, the app falls back to Porphyry and labels the chart so you know.',
  },
  {
    q: 'Why does my Ascendant differ from another site?',
    a: 'Usually the birth time, the timezone offset applied to it, or the house system. A difference of four minutes of clock time moves the Ascendant by about one degree. When two sites disagree by more than a degree from the same inputs, the common causes are a different timezone or daylight-saving history for the birthplace, coordinates rounded to a different place, a birth time from a rounded source such as a birth certificate hour, or a different house system.',
  },
];

/* ------------------------------------------------------------------ */
/* how to read                                                         */
/* ------------------------------------------------------------------ */
function buildHowToRead(site) {
  const d = 'A working order for reading a birth chart: the big three, then houses, aspects and dignities, with the question to ask at each step.';
  return {
    path: '/natal-chart/how-to-read-your-birth-chart',
    title: 'How to Read Your Birth Chart | Astraea',
    description: d,
    ogType: 'article',
    jsonLd: [articleSchema(site, {
      path: '/natal-chart/how-to-read-your-birth-chart',
      headline: 'How to read your birth chart',
      description: d,
      published: '2026-11-29',
      modified: UPDATED,
    })],
    trail: [
      { label: 'Astraea', path: '/astrology' },
      { label: 'Natal chart', path: '/natal-chart' },
      { label: 'How to read a chart' },
    ],
    body: `
<p class="eyebrow">Guide</p>
<h1>How to read your birth chart</h1>
<p class="lede">A chart is dense on purpose. Read it in four passes and it stops being a wall of glyphs: the big three, then the houses, then the aspects, then the condition of each planet.</p>

${keyFacts('The short version', [
    'Read the Sun, Moon and Ascendant first. They answer who, what it feels like, and how it arrives.',
    'Then read which house each planet sits in. The sign describes the style; the house describes the department of life.',
    'Then read the aspects. They describe which parts of the chart work together and which argue.',
    'Then read dignity and retrograde state. They describe how freely a planet can act.',
    'One placement on its own means very little. The reading is the conversation between them.',
  ])}

<h2>What is the first thing to look at in a birth chart?</h2>
${answer('Start with the Sun, the Moon and the Ascendant. The Sun sign describes the core function, the Moon describes the emotional habit, and the Ascendant describes the manner of arrival. Together they give a working hypothesis you can then correct with the houses and aspects.')}

<h3>Step 1: the big three</h3>
<p>The Sun is the engine: what the person is trying to become. The Moon is the weather: what soothes, what unsettles, what happens before any decision. The Ascendant is the door: the first impression and the point from which the whole chart is rotated. In Astraea the Chart tab puts all three at the top, with the chart ruler named beside the Ascendant.</p>

<h3>Step 2: the houses</h3>
<p>A planet in a sign says how it acts. The same planet in a house says where. Saturn in Leo in the second house is not the same reading as Saturn in Leo in the ninth, even though the sign is identical. If the birth time is approximate, treat the house numbers as a sketch and the signs as the fact.</p>
<p>The house meanings used by the app are the standard twelve: self and body, money, speech and siblings, home, creativity, work and health habits, partnership, shared resources, belief and travel, career, friends and groups, and solitude.</p>

<h3>Step 3: the aspects</h3>
<p>An aspect is an angle between two points. Conjunctions fuse, trines and sextiles cooperate, squares and oppositions create usable friction. The orb is how far from exact an aspect is allowed to count, and a tight orb matters more than a wide one. Astraea shows the orb in degrees next to every aspect and sorts by tightness.</p>

<h3>Step 4: condition</h3>
<p>Dignity describes whether a planet is comfortable in the sign it occupies: domicile and exaltation help, detriment and fall hinder. Retrograde motion does not make a planet weaker; it changes how the function shows up, usually turned inward or delayed. Sect, meaning whether the birth was by day or by night, changes how several planets are weighed.</p>

<h2>A reading order you can reuse</h2>
<ol>
  <li>Name the Sun, Moon and Ascendant in one sentence each.</li>
  <li>Find the chart ruler and where it sits. That is the chart's captain.</li>
  <li>Note which house holds the most planets. That department is where the life keeps happening.</li>
  <li>Read the three tightest aspects and say what they connect.</li>
  <li>Check the element and modality balance: what is missing is as informative as what is loud.</li>
  <li>Only then read the individual placements in detail.</li>
</ol>

<div class="cta"><a class="btn" href="/">Open the chart view</a><a class="btn ghost" href="/natal-chart">See the worked example</a></div>

${faqBlock([
    { q: 'How long does it take to read a chart?', a: 'The first pass over the big three, the houses and the tightest aspects takes about ten minutes. A thorough reading of every placement and aspect takes an hour or more, which is why the app spreads it over the chart, analysis and playbook views.' },
    { q: 'Do I need an exact birth time?', a: 'For signs, aspects and the calendar, no. For the Ascendant, the Midheaven and the house cusps, yes, to within a few minutes. A noon chart is honest about what it cannot know.' },
    { q: 'Is a whole sign chart wrong?', a: 'No, it is an older convention. Whole sign puts each sign in one house from the Ascendant, which is simpler and less sensitive to birth time. Placidus divides the sky by time instead. Both are shown, labelled, and neither is a mistake.' },
    { q: 'What is a void-of-course Moon?', a: 'The stretch after the Moon makes its last major aspect in a sign and before it enters the next. The app computes it per chart and treats it as poor weather for starting something, not as a prohibition.' },
  ], 'Reading questions')}
`,
  };
}

/* ------------------------------------------------------------------ */
/* horoscope index and sign pages                                      */
/* ------------------------------------------------------------------ */
function buildHoroscopeIndex() {
  const sky = snapshot();
  const moon = signOf(sky.pos.Moon.lon);
  return {
    path: '/horoscope',
    title: 'Daily Horoscope From Live Planetary Data | Astraea',
    description: 'Twelve sign horoscopes from the current computed positions, with the interpretation written per sign. Today, this week and this month for every sign.',
    jsonLd: [faqSchema(FAQ_HOROSCOPE)],
    trail: [{ label: 'Astraea', path: '/astrology' }, { label: 'Horoscope' }],
    body: `
<p class="eyebrow">Today</p>
<h1>Daily horoscope, from computed positions</h1>
<p class="lede">The positions on these pages are computed; the sign readings that interpret them are written per sign. The twelve signs differ because the same sky falls in a different house for each of them.</p>
<p class="small muted">${CACHING_LINE}</p>

${keyFacts('The sky right now', [
    `Sun in ${signOf(sky.pos.Sun.lon).name} at ${degreeLabel(sky.pos.Sun.lon)}, ${dayLabel(sky.at)}.`,
    `Moon in ${moon.name} at ${degreeLabel(sky.pos.Moon.lon)}, ${sky.phaseName.toLowerCase()}, ${Math.round(sky.illumination * 100)}% illuminated.`,
    `Mercury in ${signOf(sky.pos.Mercury.lon).name}${sky.pos.Mercury.retro ? ', retrograde' : ', direct'}; Venus in ${signOf(sky.pos.Venus.lon).name}; Mars in ${signOf(sky.pos.Mars.lon).name}.`,
    `${retroSentence(sky)}.`,
    'House numbers on the sign pages are whole-sign houses counted from that sign, so they describe the sky above the sign, not your own birth chart.',
  ])}
<p class="small muted">For your own chart, cast it in <a href="/">the app</a>: the same sky read against your natal positions is a different reading entirely, and that is what the calendar does.</p>

<h2>Pick a sign</h2>
<div class="grid g4">
${SIGN_KEYS.map((key, i) => {
    const s = SIGNS[i];
    const moonHouse = solarHouse(sky.pos.Moon.lon, i);
    return `<a class="tile" href="${signPath(key)}"><b><span class="glyph">${s.glyph}</span> ${s.name}</b><span>Moon in your ${ordinal(moonHouse)} house</span></a>`;
  }).join('')}
</div>

<h2>Why these horoscopes are different from a magazine's</h2>
<p>A newspaper horoscope is written once and printed twelve times. These are assembled from an ephemeris at the moment of the request: the Moon's sign and degree, its phase, the motion of Mercury, the sign of Venus and Mars, and which whole-sign house each falls in for the sign you picked. Change the day and the reading changes because the sky changed.</p>
<p>That also means these pages cannot flatter you. If the Moon is in your twelfth house and Mars is retrograde, the page says so, and it says what that combination is traditionally read as being good for.</p>

${faqBlock(FAQ_HOROSCOPE)}
`,
  };
}

const FAQ_HOROSCOPE = [
    { q: 'Are these horoscopes written by an astrologer?', a: 'The astronomical statements are computed. The sign readings that interpret them were written by the person who built Astraea, and are fixed per sign. Nothing on the page is generated by a language model at request time.' },
    { q: 'How often do the horoscopes change?', a: 'Daily, because the Moon changes sign roughly every two and a half days. The weekly section uses the next seven days of Moon positions and the monthly section lists the month\'s lunations and retrogrades.' },
    { q: 'Should I read my Sun sign or my rising sign?', a: 'Either. A Sun sign reading is the common convention. A rising sign reading often fits better for timing, because the Ascendant sets the houses. Astraea reads both in the app, where the real chart is available.' },
    { q: 'Do the twelve signs get different skies?', a: 'They get the same sky in different houses. The Moon is in one sign for everyone, but that sign is the first house for one sign and the seventh for another, and the house is what turns a planetary condition into a statement about a department of life.' },
];

const ordinalList = (nums) => nums.map((n) => ordinal(n)).join(', ');

/**
 * One sign page for one instant. Exported with an `at` argument so the copy QA
 * test can render every sign on many dates; the router calls it with today.
 */
export function buildSignAt(key, index, site, at = new Date()) {
  const sign = SIGNS[index];
  const copy = SIGN_COPY[key];
  const sky = snapshot(at);
  const wk = week(at);
  const month = monthOf(at);
  const moonSign = signOf(sky.pos.Moon.lon);
  const sunSign = signOf(sky.pos.Sun.lon);
  const moonHouse = solarHouse(sky.pos.Moon.lon, index);
  const sunHouse = solarHouse(sky.pos.Sun.lon, index);
  const mercuryHouse = solarHouse(sky.pos.Mercury.lon, index);
  const venusHouse = solarHouse(sky.pos.Venus.lon, index);
  const marsHouse = solarHouse(sky.pos.Mars.lon, index);

  const path = signPath(key);
  const title = `${sign.name} Horoscope for Today, Week and Month | Astraea`;
  const description = `Today's sky for ${sign.name}: the Moon in your ${ordinal(moonHouse)} house, the Sun in your ${ordinal(sunHouse)}, and the week ahead. Astronomy computed; interpretation written per sign.`;

  const weekMoonPath = wk.map((d) => `${signOf(d.pos.Moon.lon).name} (${d.weekday.slice(0, 3)})`).join(', ');
  const weekHouses = wk.map((d) => solarHouse(d.pos.Moon.lon, index));

  /* The monthly section is read relative to today: what has happened is in the
     past tense, what has not is listed as upcoming, and in the last week of the
     month next month's lunations and stations are included. */
  const monthStart = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1));
  const lastDay = new Date(monthEnd.getTime() - 86400000).getUTCDate();
  const nearEnd = at.getUTCDate() > lastDay - 8;
  const horizonEnd = nearEnd
    ? new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 2, 1))
    : monthEnd;
  const comingLunations = lunationsBetween(monthStart, horizonEnd);
  const monthStations = stations(at, 95).filter((s) => s.at >= monthStart && s.at < horizonEnd);
  const lunationLines = comingLunations.map((l) => {
    const when = `${l.at.getUTCDate()} ${l.at.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })} at ${clockUtc(l.at)}`;
    const house = ordinal(solarHouse(l.sign * 30 + 1, index));
    return l.at < at
      ? `${l.kind} in ${SIGNS[l.sign].name} occurred on ${when}, in your ${house} house`
      : `${l.kind} in ${SIGNS[l.sign].name} falls on ${when}, in your ${house} house`;
  });
  const stationLines = monthStations.slice(0, 6).map((s) => `${s.body} stations ${s.direction} on ${s.at.getUTCDate()} ${s.at.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })} at ${clockUtc(s.at)} in ${SIGNS[s.sign].name}`);

  const faq = [
    {
      q: `What does today's horoscope say for ${sign.name}?`,
      a: `The Moon is in ${moonSign.name} at ${degreeLabel(sky.pos.Moon.lon)} and ${sky.phaseName.toLowerCase()}, which falls in the ${ordinal(moonHouse)} house counted from ${sign.name}: ${HOUSE_THEME[moonHouse - 1]}. The Sun is in ${sunSign.name} in your ${ordinal(sunHouse)} house. ${sky.retro.length ? `${listOf(sky.retro)} ${sky.retro.length === 1 ? 'is' : 'are'} retrograde.` : 'No planet is retrograde.'}`,
    },
    {
      q: `Which house is the Moon in for ${sign.name} this week?`,
      a: `The Moon moves through ${weekMoonPath}, so it crosses your ${ordinalList([...new Set(weekHouses)])} houses across the week. Each shift changes which department of life the day's attention lands on.`,
    },
    {
      q: `What is ${sign.name}'s ruling planet?`,
      a: `${SIGN_RULER[key]} rules ${sign.name}. In your own chart the ruler's sign and house matter more than its condition in the sky, which is why the app names your chart ruler next to the Ascendant.`,
    },
    {
      q: `Is this ${sign.name} horoscope for my Sun sign or my rising sign?`,
      a: `These houses are counted from ${sign.name} itself, which matches a Sun sign reading. If you know your rising sign, the same sky will land in different houses for you; cast the chart in the app to see it against your own Ascendant.`,
    },
    {
      q: `How is the ${sign.name} horoscope calculated?`,
      a: `From the geocentric positions of the ten planets at 12:00 UTC, computed once for the UTC day and cached for it. The Moon's sign and degree, its phase, retrogrades and the whole-sign houses all come from that snapshot. The interpretation for ${sign.name} is written copy that does not change day to day.`,
    },
  ];

  return {
    path,
    title,
    description,
    jsonLd: [faqSchema(faq), articleSchema(site, {
      path, headline: `${sign.name} horoscope`, description, published: '2026-11-29', modified: sky.day,
    })],
    trail: [{ label: 'Astraea', path: '/astrology' }, { label: 'Horoscope', path: '/horoscope' }, { label: sign.name }],
    body: `
<p class="eyebrow">${sign.element} | ${sign.modality} | ruled by ${SIGN_RULER[key]}</p>
<h1><span class="glyph">${sign.glyph}</span> ${sign.name} horoscope</h1>
<p class="lede">Today, ${dayLabel(sky.at)}. Moon in ${moonSign.name}, ${sky.phaseName.toLowerCase()}, your ${ordinal(moonHouse)} house. Sun in ${sunSign.name}, your ${ordinal(sunHouse)} house.</p>
<p class="small muted">Computed for ${instantStamp(sky.at)}. ${moonDayPath(sky)}. ${CACHING_LINE}</p>

${keyFacts(`Today for ${sign.name}`, [
    `Moon in ${moonSign.name} at ${degreeLabel(sky.pos.Moon.lon)}, ${Math.round(sky.illumination * 100)}% illuminated and ${sky.phaseName.toLowerCase()}.`,
    moonTiming(sky) ? `${moonTiming(sky).charAt(0).toUpperCase() + moonTiming(sky).slice(1)}.` : '',
    `That is your ${ordinal(moonHouse)} house: ${HOUSE_THEME[moonHouse - 1]}.`,
    `Sun in ${sunSign.name} in your ${ordinal(sunHouse)} house; Mercury in your ${ordinal(mercuryHouse)}.`,
    `${retroSentence(sky)}.`,
    `The sign's own instruction: ${sign.do[0].toLowerCase()}.`,
  ])}

<h2>What is today's ${sign.name} horoscope?</h2>
${answer(`The Moon is in ${moonSign.name} today, which is the ${ordinal(moonHouse)} house counted from ${sign.name}: ${HOUSE_THEME[moonHouse - 1]}. With the Sun in ${sunSign.name} in your ${ordinal(sunHouse)}, the day's attention sits there while the Moon adds a passing mood. ${sky.retro.length ? `${listOf(sky.retro)} ${sky.retro.length > 1 ? 'are' : 'is'} retrograde, which many astrologers read as a time for revision.` : 'No planet is retrograde, so nothing in the sky is emphasising revision.'}`)}

<p>${copy.stance}</p>
<p>${copy.watch}</p>

<h2>Where the sky falls in your chart today</h2>
<div class="card scroll">
<table>
  <caption>Whole-sign houses counted from ${sign.name}. Longitudes are apparent geocentric, computed for ${dayLabel(sky.at)} at 12:00 UTC.</caption>
  <thead><tr><th>Body</th><th class="num">Position</th><th class="num">House</th><th>Theme</th><th class="num">Speed</th></tr></thead>
  <tbody>
    ${bodyRow('Sun', sky.pos, sunHouse)}
    ${bodyRow('Moon', sky.pos, moonHouse)}
    ${bodyRow('Mercury', sky.pos, mercuryHouse)}
    ${bodyRow('Venus', sky.pos, venusHouse)}
    ${bodyRow('Mars', sky.pos, marsHouse)}
  </tbody>
</table>
</div>
<p class="small muted">Venus falls in your ${ordinal(venusHouse)} house and Mars in your ${ordinal(marsHouse)}. Jupiter through Pluto move slowly enough that their house changes once a year or less, so read them on the chart page rather than here.</p>

<h2>${sign.name} this week</h2>
<p>The Moon travels through ${weekMoonPath}. For ${sign.name} that means it moves across your ${ordinalList([...new Set(weekHouses)])} houses, so the week has ${new Set(weekHouses).size} distinct moods rather than one. ${copy.focus.charAt(0).toUpperCase() + copy.focus.slice(1)} is the thread worth holding while it shifts.</p>
<div class="card scroll">
<table>
  <caption>The next seven days, computed at 12:00 UTC each day.</caption>
  <thead><tr><th>Day</th><th>Moon</th><th>Phase</th><th class="num">House for ${sign.name}</th></tr></thead>
  <tbody>${wk.map((d, i) => `<tr>
    <td>${esc(d.short)}</td>
    <td><span class="glyph">${signOf(d.pos.Moon.lon).glyph}</span> ${esc(signOf(d.pos.Moon.lon).name)}</td>
    <td>${esc(d.phaseName)}</td>
    <td class="num">${weekHouses[i]}</td>
  </tr>`).join('')}</tbody>
</table>
</div>

<h2>${sign.name} this month</h2>
<p>${nearEnd ? 'The month is ending, so next month\'s lunations and stations are included where they fall. ' : ''}${lunationLines.length ? `${lunationLines.join('; ')}.` : 'No lunation falls inside this window.'}</p>
${stationLines.length ? `<p>Upcoming stations: ${stationLines.join('; ')}.</p>` : ''}
${month.days.some((d) => d.retro.includes('Mercury'))
    ? `<p>Mercury is retrograde for part of this month; it is now in your ${ordinal(mercuryHouse)} house for ${sign.name}: ${HOUSE_THEME[mercuryHouse - 1]}. Read it as revision, not as a ban on speaking.</p>`
    : `<p>Mercury stays direct all month, so ${sign.name} can send the message and expect an answer.</p>`}
<p class="small muted">A monthly reading for your own chart, with the transits to your natal positions, is on the Calendar tab in the app.</p>

<h2>${sign.name} in one line</h2>
<p>${esc(sign.essence.charAt(0).toUpperCase() + sign.essence.slice(1))}. For ${esc(sign.name)}, the day's instruction is this: ${esc(sign.do[0])}. The trap it names is the opposite: ${esc(sign.dont[0])}.</p>

${faqBlock(faq, `${sign.name} questions`)}

<h2>Other signs</h2>
<div class="grid g4">
${SIGN_KEYS.map((k, i) => (k === key ? '' : `<a class="tile" href="${signPath(k)}"><b><span class="glyph">${SIGNS[i].glyph}</span> ${SIGNS[i].name}</b><span>${esc(SIGNS[i].keyword)}</span></a>`)).join('')}
</div>
`,
  };
}

/* ------------------------------------------------------------------ */
/* ephemeris                                                           */
/* ------------------------------------------------------------------ */
function buildEphemeris(site) {
  const sky = snapshot();
  const month = monthOf();
  const path = '/ephemeris';
  const d = "Today's geocentric planetary longitudes, speeds and retrograde states, plus a day-by-day table for the rest of the month.";
  return {
    path,
    title: "Planetary Positions Today and This Month | Astraea",
    description: d,
    jsonLd: [
      datasetSchema(site, {
        name: `Planetary positions, ${sky.day}`,
        description: 'Apparent geocentric ecliptic longitudes of the ten planets at 12:00 UTC, with daily motion and retrograde state.',
        path,
        modified: sky.day,
        variables: ['ecliptic longitude', 'zodiac sign', 'daily motion', 'retrograde state'],
      }),
      faqSchema(FAQ_EPHEMERIS),
    ],
    trail: [{ label: 'Astraea', path: '/astrology' }, { label: 'Ephemeris' }],
    body: `
<p class="eyebrow">Reference</p>
<h1>Planetary positions today</h1>
<p class="lede">The geocentric longitude of every planet, refreshed daily. The same values drive the horoscope pages and the app.</p>
<p class="small muted">Computed for ${instantStamp(sky.at)}. ${moonDayPath(sky)}. ${CACHING_LINE}</p>

${keyFacts('How to read this table', [
    'Longitude is measured along the ecliptic in the tropical zodiac, so 0 degrees Aries is the March equinox point.',
    'The degree shown is inside the sign, not the absolute longitude. 17 degrees 24 minutes of Sagittarius is 257 degrees 24 minutes absolute.',
    'Speed is the change in longitude per day. A negative speed with an Rx mark means the planet is retrograde.',
    'The Sun and Moon never carry an Rx mark: they never turn retrograde as seen from Earth.',
    'Values are cached per UTC day, so every reader sees the same table for the same date.',
  ])}

<h2>Where are the planets today?</h2>
${answer(`On ${dayLabel(sky.at)} the Sun is at ${degreeLabel(sky.pos.Sun.lon)} ${sunName(sky)} and the Moon at ${degreeLabel(sky.pos.Moon.lon)} ${moonName(sky)}. ${sky.retro.length ? `${sky.retro.join(', ')} ${sky.retro.length === 1 ? 'is' : 'are'} retrograde.` : 'All ten planets are direct.'}`)}

<div class="card scroll">
<table>
  <caption>Apparent geocentric positions, ${sky.day} 12:00 UTC. Tropical zodiac.</caption>
  <thead><tr><th>Body</th><th class="num">Longitude</th><th class="num">Absolute</th><th class="num">Daily motion</th></tr></thead>
  <tbody>${BODY_LIST.map((b) => {
    const p = sky.pos[b];
    return `<tr>
      <td><span class="glyph">${PLANETS[b] ? PLANETS[b].glyph : ''}</span> ${esc(bodyName(b))}${p.retro ? '<span class="rx">Rx</span>' : ''}</td>
      <td class="num">${degreeLabel(p.lon)} ${esc(signOf(p.lon).name)}</td>
      <td class="num">${p.lon.toFixed(2)}\u00b0</td>
      <td class="num">${p.speed >= 0 ? '+' : ''}${p.speed.toFixed(3)}\u00b0</td>
    </tr>`;
  }).join('')}</tbody>
</table>
</div>

<h2>This month, day by day</h2>
<p>The five fastest bodies for every day of ${month.days[0].at.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}. Slow planets move less than a degree a month, so a daily table of them would repeat.</p>
<div class="card scroll">
<table>
  <caption>Positions at 12:00 UTC each day. Signs are abbreviated; Rx marks retrograde motion.</caption>
  <thead><tr><th class="num">Day</th><th>Sun</th><th>Moon</th><th>Mercury</th><th>Venus</th><th>Mars</th></tr></thead>
  <tbody>${month.days.map((d2) => `<tr>
    <td class="num">${d2.day}</td>
    ${['Sun', 'Moon', 'Mercury', 'Venus', 'Mars'].map((b) => {
    const p = d2.pos[b];
    return `<td class="num">${degreeLabel(p.lon)} ${signOf(p.lon).name.slice(0, 3)}${p.retro ? '<span class="rx">Rx</span>' : ''}</td>`;
  }).join('')}
  </tr>`).join('')}</tbody>
</table>
</div>

<h2>Where the numbers come from</h2>
<p>Positions are computed with astronomy-engine, which evaluates the VSOP87 planetary series and NOVAS-derived corrections, as apparent geocentric ecliptic longitudes. Astraea compares its output with the Swiss Ephemeris at 200 instants from 1900 to 2100 and publishes the measured disagreement on the <a href="/methodology">methodology page</a>. Nothing here is copied from another almanac.</p>
<p>The same data is available as JSON at <a href="/api/sky/today">/api/sky/today</a>, with a documented schema, no personal data and a per-address rate limit.</p>

${faqBlock(FAQ_EPHEMERIS, 'Ephemeris questions')}
`,
  };
}

const sunName = (sky) => signOf(sky.pos.Sun.lon).name;
const moonName = (sky) => signOf(sky.pos.Moon.lon).name;

const FAQ_EPHEMERIS = [
  { q: 'What is an ephemeris?', a: 'A table of computed planetary positions over time. An ephemeris gives the longitude of each body for a date and time, which is the raw material for a chart. Astraea computes these values instead of shipping a printed table.' },
  { q: 'Are the positions geocentric or heliocentric?', a: 'Geocentric: where each planet appears from Earth. That is what astrology uses, because a chart is drawn from a place on Earth looking out. Heliocentric positions would put the Earth in the middle and are not used here.' },
  { q: 'Why is my planet in a different sign on another site?', a: 'Usually a difference in zodiac. Tropical longitudes start at the March equinox; sidereal longitudes subtract ayanamsa, which is about 24 degrees now, so a planet at the end of a tropical sign can appear one sign earlier in a sidereal chart.' },
  { q: 'What does Rx mean?', a: 'Retrograde. The planet appears to move backwards through the zodiac from Earth because of the relative orbital speeds. It is a viewing effect, not an actual reversal, and the app reads it as a change of emphasis rather than a bad omen.' },
  { q: 'Why only ten planets?', a: 'The ten bodies from the Sun to Pluto are the ones a chart is normally read from. The app also computes Chiron, Lilith and the mean lunar nodes, and those appear on the chart page rather than in this table.' },
];

/* ------------------------------------------------------------------ */
/* retrogrades                                                         */
/* ------------------------------------------------------------------ */
function buildRetrogrades(site) {
  const sky = snapshot();
  const list = stations(new Date(`${sky.day}T00:00:00Z`), 150);
  const durations = retrogradeDurations(sky.at);
  const nowRetro = sky.retro;
  /* Mercury's rhythm, measured rather than remembered. */
  const mercurySpans = retrogradeHistory(
    'Mercury',
    new Date(Date.UTC(sky.at.getUTCFullYear() - 2, 0, 1)),
    24,
  ).filter((s) => s.end < sky.at);
  const mercuryMean = mercurySpans.length
    ? Math.round(mercurySpans.reduce((a, s) => a + s.days, 0) / mercurySpans.length)
    : null;
  const mercuryLine = mercurySpans.length
    ? `Mercury completed ${mercurySpans.length} retrogrades in the two years to ${sky.day}, averaging ${mercuryMean} days each; the next computed stations are listed below.`
    : 'The next computed Mercury stations are listed below.';
  const path = '/ephemeris/retrogrades';
  const d = 'Which planets are retrograde today, when each one turns, and what the retrograde flag actually measures.';

  return {
    path,
    title: 'Retrograde Planets Right Now | Astraea',
    description: d,
    jsonLd: [
      datasetSchema(site, {
        name: `Retrograde planets and stations, ${sky.day}`,
        description: 'Current retrograde state of the planets and the computed station dates for Mercury through Pluto over the next 150 days.',
        path,
        modified: sky.day,
        variables: ['retrograde state', 'station date', 'station direction', 'sign at station'],
      }),
      faqSchema(FAQ_RETRO),
    ],
    trail: [{ label: 'Astraea', path: '/astrology' }, { label: 'Ephemeris', path: '/ephemeris' }, { label: 'Retrogrades' }],
    body: `
<p class="eyebrow">Reference</p>
<h1>Retrograde planets right now</h1>
<p class="lede">A retrograde planet is not moving backwards; it is being overtaken by the Earth, and the geometry makes it look that way.</p>
<p class="small muted">Computed for ${instantStamp(sky.at)}. ${moonDayPath(sky)}.</p>

${keyFacts('Today', [
      nowRetro.length
        ? `${nowRetro.length === 1 ? 'One planet is' : `${nowRetro.length} planets are`} retrograde: ${nowRetro.join(', ')}.`
        : 'No planet is retrograde today.',
      'Retrograde motion is an effect of relative orbital speed seen from Earth, not a reversal of the planet.',
      mercuryLine,
      'The app reads retrograde motion as review and repair rather than as a ban on action.',
      `The slow planets can stay retrograde for months. The measured length of each outer planet's current retrograde is stated below, computed from the ephemeris rather than assumed.`,
    ])}

<h2>Which planets are retrograde today?</h2>
${answer(nowRetro.length
      ? `On ${dayLabel(sky.at)} the retrograde planets are ${nowRetro.join(', ')}. They are marked Rx on every ephemeris table on the site. ${nowRetro.includes('Mercury') ? 'Mercury retrograde is the one most people notice, because it covers messages, contracts and travel.' : 'Mercury is direct, so messages and scheduling are not being delayed by its motion.'}`
      : `On ${dayLabel(sky.at)} every planet is direct. The Sun and Moon are never retrograde, and on this date none of the other eight is either.`)}

<div class="card scroll">
<table>
  <caption>Retrograde state of the eight bodies that can turn retrograde.</caption>
  <thead><tr><th>Planet</th><th>State</th><th class="num">Daily motion</th><th class="num">Position</th></tr></thead>
  <tbody>${['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'].map((b) => {
      const p = sky.pos[b];
      return `<tr>
        <td><span class="glyph">${PLANETS[b] ? PLANETS[b].glyph : ''}</span> ${esc(bodyName(b))}</td>
        <td>${p.retro ? '<span class="rx" style="margin:0">Rx</span> retrograde' : 'Direct'}</td>
        <td class="num">${p.speed >= 0 ? '+' : ''}${p.speed.toFixed(3)}\u00b0</td>
        <td class="num">${degreeLabel(p.lon)} ${esc(signOf(p.lon).name)}</td>
      </tr>`;
    }).join('')}</tbody>
</table>
</div>

<h2>Upcoming stations</h2>
<p>A station is the day a planet appears to stop before changing direction. These are computed by sampling the daily motion and narrowing the flip to the hour, over the next 150 days.</p>
${list.length ? `<div class="card scroll">
<table>
  <caption>Stations from ${sky.day} onwards. The sign is where the planet is standing still.</caption>
  <thead><tr><th>Date</th><th>Planet</th><th>Turns</th><th>Sign</th></tr></thead>
  <tbody>${list.map((s) => `<tr>
    <td>${s.at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}</td>
    <td><span class="glyph">${PLANETS[s.body] ? PLANETS[s.body].glyph : ''}</span> ${esc(bodyName(s.body))}</td>
    <td>${s.direction}</td>
    <td>${esc(SIGNS[s.sign].name)}</td>
  </tr>`).join('')}</tbody>
</table>
</div>` : '<p class="notice">No station falls inside the next 150 days for these bodies.</p>'}

<h2>How long a retrograde lasts</h2>
<p>Measured from the ephemeris around today: each span is the current retrograde, or the nearest one when the planet is direct. Whole days, computed rather than assumed.</p>
<div class="card scroll">
<table>
  <caption>Measured retrograde spans for the three slowest planets.</caption>
  <thead><tr><th>Planet</th><th>From</th><th>To</th><th class="num">Days</th></tr></thead>
  <tbody>${durations.map((row) => `<tr>
    <td>${esc(bodyName(row.body))}</td>
    <td>${row.start.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}</td>
    <td>${row.end.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}</td>
    <td class="num">${row.days}</td>
  </tr>`).join('')}</tbody>
</table>
</div>

<h2>What a retrograde is not</h2>
<p>The planet does not stop and it does not go backwards. The Earth and the planet are both orbiting the Sun at different speeds, and while the Earth passes on the inside of the turn, the planet's direction against the fixed stars appears to reverse for a while. Mercury, being fast and close, does this most often. The outer planets turn less often but stay retrograde for months; the measured durations are in the table above.</p>
<p>That is also why the flag depends on your vantage point: a chart cast on Mars would not see Mercury retrograde at the same moment.</p>
<p><a href="/ephemeris">Back to the full ephemeris</a> | <a href="/forecast">What the sky is doing</a></p>

${faqBlock(FAQ_RETRO, 'Retrograde questions')}
`,
  };
}

const FAQ_RETRO = [
  { q: 'What does retrograde mean?', a: 'A planet appears to move backwards through the zodiac from Earth because the Earth is overtaking it on the inside of the orbit. It is a perspective effect. Astrologically it is read as a change of emphasis, usually toward revision rather than initiation.' },
  { q: 'How long does Mercury retrograde last?', a: 'The span changes each cycle, so this page measures it instead of quoting a rule of thumb. The station list and the measured durations above are computed from the ephemeris for the current period, and they are the authority for it.' },
  { q: 'Which planets are retrograde the longest?', a: 'Pluto, then Neptune and Uranus. Each spends months of the year apparently retrograde because its orbital period is so much longer than the Earth\'s. The current measured span for each is listed in the table above, computed from the ephemeris.' },
  { q: 'Should I avoid signing anything during a retrograde?', a: 'That is a popular rule and it is not a rule here. The app treats retrograde as a prompt to re-read, back up and confirm, which is useful advice whether or not the planet is involved.' },
];

/* ------------------------------------------------------------------ */
/* forecast                                                            */
/* ------------------------------------------------------------------ */
function buildForecast(site) {
  const sky = snapshot();
  const wk = week();
  const aspects = currentAspects(sky.pos, 3);
  const d = 'The sky now: Moon sign and phase, active aspects between the moving planets and what each one presses on.';
  return {
    path: '/forecast',
    title: 'Current Sky Forecast and Transits | Astraea',
    description: d,
    jsonLd: [
      articleSchema(site, { path: '/forecast', headline: 'Current sky forecast', description: d, published: '2026-11-29', modified: sky.day }),
      faqSchema(FAQ_FORECAST),
    ],
    trail: [{ label: 'Astraea', path: '/astrology' }, { label: 'Forecast' }],
    body: `
<p class="eyebrow">The sky now</p>
<h1>Current sky forecast</h1>
<p class="lede">What the moving planets are doing today, measured against each other. For the same positions read against your own birth chart, open the app's Dashboard.</p>
<p class="small muted">Computed for ${instantStamp(sky.at)}. ${moonDayPath(sky)}.</p>

${keyFacts('Now', [
    `Moon in ${signOf(sky.pos.Moon.lon).name} at ${degreeLabel(sky.pos.Moon.lon)}, ${sky.phaseName.toLowerCase()}, ${Math.round(sky.illumination * 100)}% illuminated.`,
    `Sun in ${signOf(sky.pos.Sun.lon).name}; Mercury in ${signOf(sky.pos.Mercury.lon).name}; Venus in ${signOf(sky.pos.Venus.lon).name}; Mars in ${signOf(sky.pos.Mars.lon).name}.`,
    `${retroSentence(sky)}.`,
    aspects.length ? `The tightest aspect in the sky is ${bodyName(aspects[0].a)} ${aspects[0].asp.name} ${bodyName(aspects[0].b)}, ${aspects[0].orb.toFixed(1)} degrees from exact.` : 'No major aspect between the planets is within three degrees right now.',
    'A transit aspect describes a condition, not an event. The app scores the condition instead of predicting an outcome.',
  ])}

<h2>What is the sky doing today?</h2>
${answer(`The Moon is ${sky.phaseName.toLowerCase()} in ${signOf(sky.pos.Moon.lon).name}, and ${aspects.length ? `${aspects.length} major aspects are within three degrees, the tightest being ${bodyName(aspects[0].a)} ${aspects[0].asp.name} ${bodyName(aspects[0].b)}` : 'no major aspect is within three degrees'}. ${sky.retro.length ? `${listOf(sky.retro)} retrograde ${sky.retro.length > 1 ? 'mean' : 'means'} review is the better use of the day than launch.` : 'All planets are direct, so forward motion is supported.'}`)}

<h2>Major aspects in force</h2>
${aspects.length ? `
<div class="card scroll">
<table>
  <caption>Angles between the ten planets within three degrees of exact, at ${dayLabel(sky.at)}. Closest first.</caption>
  <thead><tr><th>Aspect</th><th>Between</th><th class="num">Orb</th><th>Reads as</th></tr></thead>
  <tbody>${aspects.map((a) => `<tr>
    <td><span class="glyph">${a.asp.glyph}</span> ${a.asp.name}</td>
    <td>${esc(bodyName(a.a))} and ${esc(bodyName(a.b))}</td>
    <td class="num">${a.orb.toFixed(1)}\u00b0</td>
    <td>${a.asp.tone}</td>
  </tr>`).join('')}</tbody>
</table>
</div>` : '<p>No aspect between the planets is inside a three degree orb at this moment. Quiet skies are common: the planets spend much of their time between exact contacts.</p>'}
<p class="small muted">Orb is the distance from exact, so a smaller number means a stronger aspect. The app shows the same list against your natal points, where a transit becomes personal.</p>

<h2>The week ahead</h2>
<div class="card scroll">
<table>
  <caption>Moon sign and phase for the next seven days, 12:00 UTC.</caption>
  <thead><tr><th>Day</th><th>Moon</th><th>Phase</th><th class="num">Illumination</th></tr></thead>
  <tbody>${wk.map((day) => `<tr>
    <td>${esc(day.weekday)} ${esc(day.short)}</td>
    <td><span class="glyph">${signOf(day.pos.Moon.lon).glyph}</span> ${esc(signOf(day.pos.Moon.lon).name)}</td>
    <td>${esc(day.phaseName)}</td>
    <td class="num">${Math.round(day.illumination * 100)}%</td>
  </tr>`).join('')}</tbody>
</table>
</div>

<h2>How a transit becomes a score</h2>
<p>A transit on its own is an angle. The calendar turns it into a number by adding the weight of each exact contact to the natal chart, the Moon's sign, phase and void-of-course share, retrogrades, eclipses and the personal day number from numerology. The result is a score from 0 to 100 and one of three labels: Favorable, Mixed or Challenging. The reasons behind the colour are listed under the selected day, so the number is never a black box.</p>
<div class="cta"><a class="btn" href="/">Score my own chart</a><a class="btn ghost" href="/ephemeris">See the positions</a></div>

${faqBlock(FAQ_FORECAST)}
`,
  };
}

const FAQ_FORECAST = [
    { q: 'What is a transit in astrology?', a: 'The position of a moving planet measured against a fixed point in a birth chart. When the angle between them matches a major aspect, the transit is called exact. The app scores the closeness and the nature of the aspect rather than calling it good or bad.' },
    { q: 'Why do retrograde periods get so much attention?', a: 'Mercury is the fastest planet and the closest to the Sun, so the Earth overtakes it more often than any other planet, which makes its retrograde the most noticeable. Mercury also governs messages and schedules. The app treats retrograde motion as a reason to review and repair rather than to stop, and the retrogrades page computes the actual stations and spans for the current period.' },
    { q: 'What is a void-of-course Moon?', a: "The period between the Moon's last major aspect in a sign and its entry into the next. Traditionally poor for beginnings and fine for finishing. Astraea computes the share of a day that falls inside it and lowers that day's score." },
    { q: 'Is a Favorable day a guarantee?', a: 'No. It is a day where the computed conditions line up, which is a statement about conditions and nothing more. The calendar exists to help you choose a moment, not to promise a result.' },
];

/* ------------------------------------------------------------------ */
/* numerology                                                          */
/* ------------------------------------------------------------------ */
function buildNumerology() {
  const numbers = [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 22, 33].filter((n) => NUMBERS[n]);
  const d = 'Pythagorean numerology computed from your own name and birth date: life path, expression, soul urge, personality and personal year.';
  return {
    path: '/numerology',
    title: 'Numerology From Your Name and Birth Date | Astraea',
    description: d,
    jsonLd: [faqSchema(FAQ_NUM)],
    trail: [{ label: 'Astraea', path: '/astrology' }, { label: 'Numerology' }],
    body: `
<p class="eyebrow">Numbers</p>
<h1>Numerology from your own name and date</h1>
<p class="lede">Astraea reduces the letters of your name and the digits of your birth date with the Pythagorean table, keeping the master numbers unreduced. The Numbers tab puts these beside the calendar, and the personal day number is folded into every daily score.</p>

${keyFacts('What is computed', [
    'Life path: the birth day, month and year reduced together, with 11, 22 and 33 kept as master numbers.',
    'Expression: every letter of the full name. Soul urge: the vowels. Personality: the consonants.',
    'Birth day number: the day of the month, reduced once.',
    'Personal year, month and day: the birth day and month combined with the current date, which is why the number changes as the calendar moves.',
    'Numerology is a separate system from astrology. Astraea shows both and never mixes one into the other\'s arithmetic.',
  ])}

<h2>What is a life path number?</h2>
${answer('The life path number is the single digit produced by reducing the digits of your full birth date, keeping 11, 22 and 33 whole if they appear. It is the number most numerology readings start from. Astraea calculates it in the browser and never sends the date anywhere.')}
<p><a href="/numerology/life-path-number">The life path calculator</a> takes a date and shows the arithmetic as well as the reading, so you can check the reduction yourself.</p>

<h2>The numbers and what they are read as</h2>
<div class="card scroll">
<table>
  <caption>The twelve values the app keeps, including the three master numbers.</caption>
  <thead><tr><th class="num">Number</th><th>Title</th><th>Read as</th></tr></thead>
  <tbody>${numbers.map((n) => `<tr>
    <td class="num">${n}</td>
    <td>${esc(NUMBERS[n].title)}</td>
    <td>${esc(NUMBERS[n].essence)}</td>
  </tr>`).join('')}</tbody>
</table>
</div>

<h2>How the letters are counted</h2>
<p>Each letter is given its Pythagorean value (A is 1 through I is 9, J is 1 again through R is 9, S is 1 through Z is 8). A name is first folded to the basic Latin alphabet: accents are removed, so Zoe with a diaeresis counts as Z, O and E, and letters such as a ligature or a crossed O are mapped to their plain equivalents. Spaces, hyphens, apostrophes and digits are skipped rather than counted. Y is treated as a consonant here; some systems count it as a vowel, and a name such as Lynn will give a different soul urge under those rules. The three master numbers are kept at every intermediate step, not only at the end, so a total of 38 reduces to 11 and stays there.</p>

<h2>Why master numbers are not reduced</h2>
<p>Eleven, twenty-two and thirty-three reduce to two, four and six on a second pass. Some traditions keep them whole because the readings differ: 11 is read as heightened sensitivity, 22 as a builder's number, 33 as teaching; many traditions recognise only 11 and 22. Astraea keeps all three and says so, rather than silently flattening them into the single digit.</p>

<h2>Numerology and the calendar</h2>
<p>Each day has a personal number, computed from the birth day and month against the current date. The daily score is a composite: the calendar adds that number's tone to the astrological score as one weighted component. It is a small weight, not the deciding factor, and the app lists the personal-number contribution with the other components under the score, so you can see exactly what it added.</p>

${faqBlock(FAQ_NUM, 'Numerology questions')}
`,
  };
}

const FAQ_NUM = [
  { q: 'How is a life path number calculated?', a: 'Add the digits of the birth month, day and year, then reduce the total to one digit, keeping 11, 22 and 33 whole. For 15 June 1990 the digits sum to 31, then 4, so the life path is 4.' },
  { q: 'Is numerology part of astrology?', a: 'No. They are separate traditions that both use a birth date. Astrology works from planetary longitudes; numerology works from digit reduction. Astraea keeps the calculations separate and shows them side by side.' },
  { q: 'Which name should I use for the expression number?', a: 'The full name as it appears on a birth certificate is the usual convention. A name you use daily gives a different number, and neither is more correct; the app uses whatever name is in the birth form.' },
  { q: 'Does the personal year change on my birthday or in January?', a: 'Astraea uses the calendar year with your birth month and day, so the personal year changes with the calendar. Some traditions reset at the birthday instead. The app states which one it uses so a disagreement is easy to trace.' },
];

function buildLifePath(url, site) {
  const raw = url.searchParams.get('date') || '';
  let result = null;
  let error = '';
  if (raw) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    const parsed = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
    const valid = parsed && parsed.getUTCFullYear() === Number(m[1])
      && parsed.getUTCMonth() === Number(m[2]) - 1 && parsed.getUTCDate() === Number(m[3]);
    if (!valid) {
      error = 'That date did not parse. Use the date picker or the form YYYY-MM-DD.';
    } else {
      const month = Number(m[2]);
      const day = Number(m[3]);
      const year = Number(m[1]);
      if (year < 1000 || year > 2999) {
        error = 'Enter a year between 1000 and 2999.';
      } else {
        const digits = `${month}${day}${year}`;
        const sum = [...digits].reduce((a, c) => a + (Number(c) || 0), 0);
        const path = reduce(sum);
        result = { date: raw, digits, sum, path, meaning: NUMBERS[path] };
      }
    }
  }

  const d = 'Enter a birth date to get the life path number, the arithmetic behind it and the reading for that number. No sign-up, nothing stored.';
  return {
    path: '/numerology/life-path-number',
    title: 'Life Path Number Calculator | Astraea',
    description: d,
    jsonLd: [faqSchema(FAQ_LIFE), appSchema(site)],
    trail: [{ label: 'Astraea', path: '/astrology' }, { label: 'Numerology', path: '/numerology' }, { label: 'Life path number' }],
    body: `
<p class="eyebrow">Calculator</p>
<h1>Life path number calculator</h1>
<p class="lede">One field, one calculation, the sum shown so you can check it. The date is used to build this page and is not stored.</p>

<form class="card" method="get" action="/numerology/life-path-number" style="max-width:520px">
  <label for="date" style="display:block;font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">Birth date</label>
  <div style="display:flex;gap:10px;flex-wrap:wrap">
    <input id="date" name="date" type="date" value="${esc(raw)}" required
      style="flex:1 1 200px;min-height:46px;padding:0 12px;border-radius:10px;border:1px solid var(--line);background:#0c0a15;color:var(--ink);font:inherit" />
    <button class="btn" type="submit">Calculate</button>
  </div>
  <p class="small muted" style="margin:10px 0 0">The form uses a normal page request, so the number appears in the HTML and can be linked or cited.</p>
</form>

${error ? `<p class="notice" role="alert">${esc(error)}</p>` : ''}
${result ? `
<section class="card facts" aria-live="polite">
  <p class="eyebrow">Life path</p>
  <p style="font-family:var(--serif);font-size:56px;line-height:1;color:var(--gold2);margin:0 0 4px">${result.path}</p>
  <p style="font-size:18px;color:var(--ink);margin:0 0 10px">${esc(result.meaning.title)}</p>
  <p>${esc(result.meaning.essence)}</p>
  <p class="small muted">Arithmetic: the digits of ${esc(result.digits)} sum to ${result.sum}, reduced to ${result.path}. ${[11, 22, 33].includes(result.path) ? 'This is a master number, so it is not reduced further.' : ''}</p>
</section>
${result.meaning.do ? `<div class="grid g2">
  <div class="card"><h3 style="margin-top:0">Do</h3><ul class="small">${result.meaning.do.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
  <div class="card"><h3 style="margin-top:0">Do not</h3><ul class="small">${result.meaning.dont.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
</div>` : ''}
` : `<p class="small muted">No date entered yet. The reading appears here, in the page itself.</p>`}

<h2>The arithmetic, spelled out</h2>
<p>Take the month as a number, the day as a number and the year as four digits. Write them as one run of digits, add each digit, and repeat on the total until one digit remains, keeping 11, 22 and 33 if they appear. For 15 June 1990 the run is 6, 15, 1990: 6 + 1 + 5 + 1 + 9 + 9 + 0 = 31, and 3 + 1 = 4. The app's Numbers tab uses exactly this method, so the calculator and the app always agree.</p>
<p class="small muted">A different tradition may add the components separately before reducing, which can land on a different master number. That is a genuine difference of method, not an error.</p>

${faqBlock(FAQ_LIFE, 'Life path questions')}
`,
  };
}

const FAQ_LIFE = [
  { q: 'What is my life path number?', a: 'Add the digits of your birth month, day and year as one run, then reduce the total to a single digit, keeping 11, 22 and 33 whole. Enter the date above and the page shows both the sum and the result.' },
  { q: 'Can a life path number be 11, 22 or 33?', a: 'Yes. Those totals are kept unreduced because the readings differ from 2, 4 and 6. A total of 11 stays 11; a total of 29 reduces to 11 as well, because 2 + 9 is 11.' },
  { q: 'Is a life path number a prediction?', a: 'No. It is a description produced by a fixed arithmetic rule, and the reading attached to it is an interpretation. Astraea presents it as a reflection tool and never as a forecast.' },
  { q: 'Is my birth date stored?', a: 'No. This page reads the date from the URL, calculates the number while building the page, and returns HTML. Nothing is written to a database and no cookie is set.' },
];

/* ------------------------------------------------------------------ */
/* digest                                                              */
/* ------------------------------------------------------------------ */
function buildDigest() {
  const sky = snapshot();

  const d = 'One email a day with your chart against the sky: the day colour, the deciding reason and the Moon. Double opt-in, one-click unsubscribe.';
  return {
    path: '/daily-digest',
    title: 'Daily Astrology Email Digest | Astraea',
    description: d,
    jsonLd: [faqSchema(FAQ_DIGEST)],
    trail: [{ label: 'Astraea', path: '/astrology' }, { label: 'Daily digest' }],
    body: `
<p class="eyebrow">Email</p>
<h1>One email a day, from your own chart</h1>
<p class="lede">Cast a chart, add an address, and each morning you get the colour of the day, the reason behind it and the Moon's condition. It is optional and it is the only part of Astraea that involves a server.</p>

${keyFacts('How it works', [
    'You need a chart first: the digest is read against a birth time and place.',
    'The address must be confirmed from the email before anything is sent. One step, one click.',
    'Every message carries a one-click unsubscribe link. Unsubscribing stops all future mail immediately.',
    'The digest sends at 06:00 in your own timezone by default, once a day at most.',
    'The stored profile is the birth date, time, place and coordinates needed to compute the day, plus the email address. Nothing else.',
  ])}

<h2>What does the daily digest contain?</h2>
${answer('One short email: the day colour and score for your chart, the single reason that moved the score most, the Moon sign, phase and percentage lit, and the personal day number. It is the calendar entry for today, not a general horoscope.')}

<div class="card">
  <p class="eyebrow">Example digest</p>
  <p style="font-family:var(--serif);font-size:22px;color:var(--ink);margin:0 0 6px">${Math.round(sky.illumination * 100)}% Moon | ${esc(sky.phaseName)}</p>
  <p class="small" style="margin:0">Moon in ${esc(signOf(sky.pos.Moon.lon).name)}, ${esc(sky.phaseName.toLowerCase())}. ${sky.retro.length ? `${esc(listOf(sky.retro))} retrogrades in the sky right now.` : 'Direct motion across the board.'} The colour and the deciding reason are computed from your own chart, which this page does not have.</p>
  <p class="small muted" style="margin:10px 0 0">This example uses today's real sky. The label is one of Favorable, Mixed or Challenging once your chart is scored.</p>
</div>

<h2>Privacy, stated plainly</h2>
<p>An address is stored in a database with the profile needed to calculate your day, a confirmation token and the date the last message was sent. The address is never sold, never used for anything except the digest, and never appears in a public page or URL. Unsubscribing keeps the record but sets a flag that stops all mail; the <a href="/privacy">privacy page</a> has the full list of fields.</p>
<p>Mail is sent through Resend. Opening a message is not tracked: there is no tracking pixel and no link decoration in the digest.</p>

<div class="cta"><a class="btn" href="/">Cast a chart and subscribe</a><a class="btn ghost" href="/privacy">Read the privacy page</a></div>

${faqBlock(FAQ_DIGEST, 'Digest questions')}
`,
  };
}

const FAQ_DIGEST = [
  { q: 'How do I unsubscribe?', a: 'Every digest has an unsubscribe link that takes effect with one click, with no login and no questions. If a message is lost, the confirmation email contains the same link.' },
  { q: 'Why do I need to confirm my address?', a: 'Double opt-in stops someone else subscribing you. The confirmation link proves the address is yours, and until it is clicked nothing is ever sent.' },
  { q: 'What time does it arrive?', a: 'The message is released for a subscriber from 06:00 in their own timezone, and the scheduler runs daily. A subscriber in Lagos and one in New York get the mail at their own morning, on the same run.' },
  { q: 'Does it include my birth data?', a: 'The email is about your chart but does not print your birth date, time or coordinates. It states the day, the colour, the reason and the Moon.' },
  { q: 'Is the digest free?', a: 'Yes. It needs no account and no payment, only a confirmed address and a chart.' },
];

/* ------------------------------------------------------------------ */
/* trust pages                                                         */
/* ------------------------------------------------------------------ */
const UPDATED_LABEL = REVIEWED_LABEL;

/* The review line names the commit as well as the date, so a page cannot claim a
   review newer than the copy it renders. Generated by content-stamp.mjs. */
const REVIEWED_NOTE = `Reviewed ${UPDATED_LABEL} at commit ${CONTENT_STAMP.commit}.`;

function buildAbout() {
  const d = 'Who builds Astraea, what the app does and does not claim, and how it is paid for.';
  return {
    path: '/about', title: 'About Astraea', description: d,
    trail: [{ label: 'Astraea', path: '/astrology' }, { label: 'About' }],
    body: `
<p class="eyebrow">About</p>
<h1>About Astraea</h1>
<p class="lede">Astraea is a browser-based astrology app built by one developer. It calculates natal charts, scores a day against the sky, and offers an optional daily email. It does not employ astrologers, and it does not claim to.</p>

<h2>Who builds it</h2>
<p>Astraea is designed, written and maintained by Abdulroqeeb, who publishes the source at <a href="https://github.com/Abdulroqeeb19/astraea" rel="noopener">github.com/Abdulroqeeb19/astraea</a>. No astrology credential is claimed for the written readings, and none is implied. The astronomical calculations rest on an open ephemeris library and a published accuracy test rather than on personal authority.</p>
<p>That is a deliberate trade. A reader can check the arithmetic, read the test that compares it with the Swiss Ephemeris, and inspect the code that produces a score. None of that is possible with a horoscope column.</p>

<h2>What it does</h2>
<ul>
  <li>Casts a tropical natal chart from a birth date, local time and place, in the browser.</li>
  <li>Reads that chart: placements, houses, aspects, dignities, element and modality balance.</li>
  <li>Scores every day for months ahead from the transits, the lunar condition and the personal number.</li>
  <li>Finds electional windows for an activity you choose.</li>
  <li>Ranks the days and hours of a month for investment, lottery, casino play and sports bets.</li>
  <li>Computes Pythagorean numerology from the name and birth date.</li>
  <li>Sends an optional daily digest, with double opt-in and one-click unsubscribe.</li>
</ul>

<h2>What it does not do</h2>
<ul>
  <li>It does not predict events, and it does not claim accuracy about the future.</li>
  <li>It does not give medical, legal, financial or safety advice. A calendar colour is not a diagnosis or an instruction.</li>
  <li>It does not store your birth chart on a server, sell data, or run advertising.</li>
  <li>It does not generate readings with a language model. The assistant answers questions about the site and the chart on screen; it does not write horoscopes.</li>
</ul>

<h2>How it is paid for</h2>
<p>Reading the chart, the calendar, the sky events, the playbook, the numbers and the journal is free. Four deeper views are paid one time each, per chart: the detailed analysis, money and work, the electional search, and the risk calendar. There is no subscription and no renewal. The live price is always shown in the app before a checkout opens, and payment runs through Paystack or a direct bank transfer confirmed by hand.</p>

<p class="small muted">This page was last reviewed on ${UPDATED_LABEL}. If something on it stops being true, that is a bug: <a href="/contact">tell us</a>.</p>

<p><a href="/methodology">Methodology and accuracy</a> | <a href="/editorial-policy">Editorial policy</a> | <a href="/privacy">Privacy</a></p>
`,
  };
}

function buildMethodology(site) {
  const d = 'Tropical zodiac, apparent geocentric longitudes, Placidus houses with a Porphyry fallback, and the measured disagreement with the Swiss Ephemeris.';
  return {
    path: '/methodology', title: 'Methodology and Accuracy | Astraea', description: d,
    ogType: 'article',
    jsonLd: [articleSchema(site, { path: '/methodology', headline: 'Methodology and accuracy', description: d, published: '2026-11-29', modified: UPDATED })],
    trail: [{ label: 'Astraea', path: '/astrology' }, { label: 'Methodology' }],
    body: `
<p class="eyebrow">Method</p>
<h1>Methodology and accuracy</h1>
<p class="lede">Everything computed here is stated here: the coordinate frame, the zodiac, the house systems, the points that are not planetary, and the measured difference from an independent ephemeris.</p>

${keyFacts('In short', [
    'Frame: apparent geocentric ecliptic longitudes, computed with astronomy-engine.',
    'Zodiac: tropical. Zero degrees Aries is the March equinox, not a fixed star.',
    'Houses: Placidus by default and whole sign by choice, with automatic Porphyry above the polar circle.',
    'Measured disagreement with the Swiss Ephemeris, generated from the test run: see the table below for the maximum for each body, the angles and the house cusps.',
    'Chiron comes from JPL SBDB orbital elements, Lilith is the mean lunar apogee, and the nodes are mean rather than true.',
    'The accuracy comparison is a test in the repository and runs on every change.',
  ])}

<h2>How are the planetary positions calculated?</h2>
${answer('Each body is evaluated with astronomy-engine, an open-source implementation of the standard planetary theories, and returned as an apparent geocentric ecliptic longitude. Apparent means light-time and aberration are included, so the value matches where the planet appears, not where it was.')}

<h2>The zodiac</h2>
<p>The tropical zodiac divides the ecliptic into twelve equal thirty degree signs measured from the vernal equinox. Because the equinox precesses, the signs have drifted about 24 degrees from the constellations of the same name. Astraea uses the tropical convention, which is what most Western astrology uses, and says so instead of leaving the reader to guess. A sidereal chart would subtract an ayanamsa and can put a planet in the previous sign.</p>

<h2>Houses</h2>
<p>Placidus divides the time it takes for a degree to rise, which is why it needs an exact birth time and latitude. It has no solution above the polar circle for some latitudes; rather than return a wrong chart, the app falls back to Porphyry and labels the chart. Whole sign is offered as an alternative and puts each sign in one house from the Ascendant. Electional search uses whole-sign houses from the Ascendant of the event chart, which is the convention for that technique.</p>

<h2>Aspects and orbs</h2>
<p>The aspect set is conjunction (0 degrees), sextile (60), square (90), trine (120) and opposition (180). The orb is the distance from exact, and it is not one number for every case: the slow-planet transits on the chart page count within 2.6 degrees, the Moon's contacts within 4.5 degrees, and the public aspect list on the forecast page shows anything inside 3 degrees. A conjunction takes its tone from the transiting body; the other four carry an easy, hard or adjusting tone. Every table prints the orb it used, so a contact can be checked rather than assumed.</p>

<h2>Points that are not planets</h2>
<p>Chiron is propagated from orbital elements published by the JPL Small-Body Database rather than from a planetary ephemeris, so it is not held to the same tolerance. Lilith is the mean lunar apogee, not the osculating one. The lunar nodes are mean nodes. The Part of Fortune is calculated by sect: the day and night formulas differ. Each of these is labelled on the chart rather than mixed in silently.</p>

<h2>Accuracy, measured</h2>
<p>This table is generated from the accuracy run, not typed. It was measured on ${ACCURACY.generated} with ${esc(ACCURACY.library.name)} ${esc(ACCURACY.library.version)} against ${esc(ACCURACY.reference)}, using the code at commit <code>${esc(ACCURACY.commit)}</code>${ACCURACY.dirty ? ', in a working tree that also held uncommitted changes' : ''}. The fixture holds ${ACCURACY.instants} instants between 1900 and 2100 and ${ACCURACY.charts} charts covering both hemispheres, the equator, the polar circle, the date line and daylight-saving transitions in both directions.</p>
<div class="card scroll">
<table>
  <caption>Measured disagreement, arcseconds of longitude. Max and mean over ${ACCURACY.instants} instants.</caption>
  <thead><tr><th>Body</th><th class="num">Max</th><th class="num">Mean</th><th class="num">Test tolerance</th></tr></thead>
  <tbody>
    ${ACCURACY.bodies.map((b) => `<tr><td>${esc(b.body)}</td><td class="num">${b.maxArcsec.toFixed(1)}</td><td class="num">${b.meanArcsec.toFixed(1)}</td><td class="num">${b.toleranceArcsec}</td></tr>`).join('')}
    <tr><td>Ascendant, Midheaven, cusps (${ACCURACY.angles.compared} charts)</td><td class="num">${ACCURACY.angles.maxArcsec.toFixed(1)}</td><td class="num">-</td><td class="num">${ACCURACY.angles.toleranceArcsec}</td></tr>
  </tbody>
</table>
</div>
<p>The tolerances are wider than the measured error on purpose: they catch a change in the mathematics without failing on a library update. A test that fails is a bug, not a rounding difference. A generated copy of this table lives in <code>src/data/accuracy.js</code>, and the test that produces it fails if the table drifts from a fresh measurement.</p>
<p><b>Chiron.</b> Chiron is propagated from JPL Small-Body Database osculating elements with a two-body orbit. Measured against the Swiss Ephemeris, it differs by up to ${(ACCURACY.chironNearEpoch.maxArcsec / 3600).toFixed(2)} degrees within ten years of the 2026 epoch, and by up to ${(ACCURACY.bodies.find((b) => b.body === 'Chiron').maxArcsec / 3600).toFixed(1)} degrees across the whole 1900 to 2100 span, because the real orbit is perturbed by Saturn and Uranus. It is shown as a computed point, not as a precision ephemeris position, and it carries its own tolerance in the test.</p>
<p><b>Moon.</b> The Moon moves fastest and has its own tolerance of ${ACCURACY.bodies.find((b) => b.body === 'Moon').toleranceArcsec} arcseconds; the measured maximum is ${ACCURACY.bodies.find((b) => b.body === 'Moon').maxArcsec.toFixed(1)} arcseconds.</p>
<p><b>Method and files.</b> The generator is <a href="${site.sameAs[0]}/blob/main/scripts/make-dense-fixture.mjs">scripts/make-dense-fixture.mjs</a>, the report is <a href="${site.sameAs[0]}/blob/main/scripts/accuracy-report.mjs">scripts/accuracy-report.mjs</a>, and the test is <a href="${site.sameAs[0]}/blob/main/tests/ephemeris-dense.test.mjs">tests/ephemeris-dense.test.mjs</a>. The repository is <a href="${site.sameAs[0]}">${site.sameAs[0].replace('https://github.com/', 'github.com/')}</a>.</p>

<h2>Time scales</h2>
<p>Instants are taken as UTC calendar dates and converted inside the library to the time scales it needs: Terrestrial Time (TT) for the planetary series, with the difference from Universal Time, delta T, taken from the library's own model rather than typed in. Positions are then reduced to apparent geocentric longitude of date. The chart facts panel prints the delta T the app used for the instant it cast, so a historical chart can be checked. Before 1900 and after 2100 the delta T model and the planetary series both degrade, which is why the accuracy fixture stops at those years and why the page does not present those dates as precision work. Birth offsets before 1970 come from the IANA timezone database, which is uneven in some regions; the chart shows the offset it used so a wrong one can be seen.</p>

<h2>Place and timezone data</h2>
<p>Place search uses the Open-Meteo geocoding API (geocoding-api.open-meteo.com), which returns coordinates and an IANA timezone name for the place. The app does not store a copy of a gazetteer. Timezone offsets, including daylight-saving rules and historical changes, are resolved by the browser's Intl implementation of the IANA timezone database, so the version is the one the reader's runtime ships; the chart facts panel prints the zone name and offset it used, and the resolved offset is what the chart is cast with. Two browsers with different database versions can disagree about a historical offset, which is why the panel makes the chosen value visible rather than leaving it implicit.</p>

<h2>What is written rather than computed</h2>
<p>Positions, houses, aspects, scores, lunations, stations and ingress dates are computed. The sentences that interpret them are written by hand, per sign and per placement. No reading is generated by a language model at request time. See the <a href="/editorial-policy">editorial policy</a> for how that line is kept.</p>

<h2>Known limits</h2>
<ul>
  <li>An unknown birth time is cast for noon, so the Ascendant and cusps are approximate. The app marks them.</li>
  <li>A day score is a summary of conditions, not a measurement of outcomes.</li>
  <li>Electional search ranks moments from the event chart; it does not know about your circumstances.</li>
  <li>Timezone history before 1970 is uneven in some regions, which can shift an Ascendant. The app uses the IANA database.</li>
</ul>

<p class="small muted">${REVIEWED_NOTE} The reference values and the comparison test live in the public repository.</p>
`,
  };
}

function buildEditorial() {
  const d = 'How the written readings are produced, what is computed rather than written, and the rules that keep the copy honest.';
  return {
    path: '/editorial-policy', title: 'Editorial Policy | Astraea', description: d,
    ogType: 'article',
    trail: [{ label: 'Astraea', path: '/astrology' }, { label: 'Editorial policy' }],
    body: `
<p class="eyebrow">Policy</p>
<h1>Editorial policy</h1>
<p class="lede">The site makes a promise that is easy to check: numbers are computed, sentences are written, and the two are never confused.</p>
<p class="small muted">${CACHING_LINE}</p>

<h2>What is computed</h2>
<p>Planetary positions, aspects, house cusps, dignities, lunation and eclipse dates, station dates, ingress dates, day scores and numerology values are calculated from code, not stored as copy and not typed by hand. If the sky changes, these change. The one daily snapshot behind the public pages is cached for the UTC day, as the note above says.</p>

<h2>What is written</h2>
<p>The interpretation is written by the person who built the app: the reading of a sign, the reading of a placement, the reasons attached to a day score, the guidance lists, and the prose on this site. A written reading is fixed per sign or per placement and does not change with the news.</p>

<h2>Rules the copy follows</h2>
<ul>
  <li>No prediction of a specific event, and no claim of accuracy about the future.</li>
  <li>No medical, legal, financial or safety advice, and no implication that a chart replaces professional help.</li>
  <li>No invented authority: no astrologer is named as an author, and no credential is claimed.</li>
  <li>No invented data: every number on a page is traceable to a computation, and the method is published.</li>
  <li>No fear selling. A hard aspect is described as friction that can be used, not as a threat.</li>
  <li>Plain language. Terms are defined where they first appear and linked to the page that explains them.</li>
  <li>No emoji, no exclamation marks, no claims about "the universe wanting" anything.</li>
</ul>

<h2>Corrections</h2>
<p>If a calculation is wrong, the fix is a code change, a test and a note, not a quietly edited sentence. If a written reading is unclear or overstated, it is rewritten. Reports go through the <a href="/contact">contact page</a>, and a confirmed calculation error is treated as a bug.</p>

<h2>Dates on pages</h2>
<p>Pages that depend on the sky state the UTC instant they were computed for. Guides and policy pages carry a review date. Nothing on the site implies a page is more current than it is.</p>

<p class="small muted">${REVIEWED_NOTE}</p>
`,
  };
}

function buildPrivacy() {
  const d = 'Where a birth chart is calculated and stored, what the digest keeps, and what leaves your browser.';
  return {
    path: '/privacy', title: 'Privacy and Birth Data | Astraea', description: d,
    trail: [{ label: 'Astraea', path: '/astrology' }, { label: 'Privacy' }],
    body: `
<p class="eyebrow">Privacy</p>
<h1>Privacy and your birth data</h1>
<p class="lede">A birth chart is sensitive: it contains a date, a time and a place, which together identify a person. Astraea is built so that the chart never has to leave the browser.</p>

${keyFacts('The short version', [
    'A natal chart is calculated on your device and stored in this browser only.',
    'No account is needed to cast a chart, and no chart is uploaded.',
    'Only the optional email digest sends anything to a server, and only after you confirm the address.',
    'There is no advertising, no third-party analytics script and no tracking pixel in the email.',
    'Sharing saves a picture of the wheel on your device. The app never puts birth details in a link.',
  ])}

<h2>What stays in your browser</h2>
<p>The birth profile (name, date, time, coordinates, place, timezone and house system), the journal entries and the last viewed state are kept in your browser's local storage. Clearing site data removes them. Nothing about a chart is transmitted when you cast it, change it or read it.</p>

<h2>Sharing a chart</h2>
<p>The chart view has <em>Save image</em>, which draws the wheel to a PNG file in your browser and downloads it to your device. Nothing is uploaded. The image shows the wheel only, so your name, birth date, time and place are not printed on it, and no birth data is placed in a web address.</p>
<p>Earlier versions of the app could create a share link, with the profile encoded in the part of the address after the <code>#</code>. Those links still open, because someone may already have sent one, but the app no longer creates them. If you have an old link, treat the whole address like the chart itself: the text after the <code>#</code> decodes to the name, date, time and place. Opening one shows the chart in the recipient's browser without saving it there.</p>

<h2>What the digest stores</h2>
<p>If you subscribe, the server stores: the email address, a confirmation token, an unsubscribe token, the minimal profile needed to calculate the day (birth date, time, place, coordinates and timezone), the time the address was confirmed, and the date the last message was sent. That is the whole record. It exists to send one email a day and to honour an unsubscribe.</p>
<p>Mail is delivered through Resend, which necessarily handles the address and the message. The digest contains no tracking pixel and no click tracking. Unsubscribing sets a flag and stops all future mail; the record is kept so the address is not accidentally re-added.</p>

<h2>One-time unlocks</h2>
<p>If you buy a feature, the account identifier from Sign in with Freebuff, the feature, the chart key and the payment reference are stored so the unlock survives a device change. The chart key is a hash of the chart's inputs, not the birth data itself. Payment card details are handled by Paystack and never reach this server.</p>

<h2>Server logs</h2>
<p>The server keeps counts to stop abuse: per-address request counters and, if an address behaves like a scanner, a block for a period of hours. These records contain an IP address and a reason, and are visible to the site owner, who can release an address.</p>

<h2>Your choices</h2>
<p>You can use every free feature without giving an address. You can unsubscribe with one click from any digest. You can clear the chart from your browser by clearing site data. When signed in, the account menu has <em>Download my data</em>, which returns the stored record and unlocks as a JSON file, and <em>Delete my data</em>, which removes the subscriber record and every unlock on the account at once. Addresses that never confirmed are deleted automatically after 30 days. For anything else, use the <a href="/contact">contact page</a>.</p>

<p class="small muted">${REVIEWED_NOTE} The sharing section changed on 30 November 2026, when links stopped being created.</p>
`,
  };
}

function buildTerms() {
  const d = 'The terms for using Astraea, including the entertainment disclaimer and the one-time unlock policy.';
  return {
    path: '/terms', title: 'Terms of Use | Astraea', description: d,
    trail: [{ label: 'Astraea', path: '/astrology' }, { label: 'Terms' }],
    body: `
<p class="eyebrow">Terms</p>
<h1>Terms of use</h1>
<p class="lede">Short, and written to be read. Using Astraea means accepting these terms.</p>

<h2>Entertainment and reflection</h2>
<p>Astrology is offered here for entertainment and reflection. Nothing on this site is a prediction, a diagnosis, or professional advice of any kind. Astraea gives no medical, legal, financial or safety guarantees, and a day score is a summary of computed conditions, not a statement about what will happen. Decisions about health, money, law or safety belong with a qualified professional and with you.</p>

<h2>Your account and your data</h2>
<p>You are responsible for the accuracy of the birth data you enter. An approximate birth time produces an approximate chart, and the interface marks what it cannot know. Do not use the site to store information about another person without their knowledge.</p>

<h2>One-time unlocks</h2>
<p>Four views are paid one time each, per chart: detailed analysis, money and work, electional search, and the risk calendar. An unlock belongs to the account that bought it and to the chart it was bought for. A new chart needs its own unlock. There is no subscription and nothing renews. Payments run through Paystack, or by direct bank transfer confirmed by hand. The live price is always shown before a checkout opens.</p>

<h2>Availability and changes</h2>
<p>The site is provided as it is. Features may change, and a calculation may be corrected without notice. Where a correction is significant, it is noted on the <a href="/methodology">methodology page</a>. The source is public, so a reader can check for themselves.</p>

<h2>Acceptable use</h2>
<p>Do not attempt to break, overload or scrape the service, and do not use it to send mail to people who did not ask for it. Repeated hostile requests are rate limited and may be blocked.</p>

<h2>Contact</h2>
<p>Questions about these terms go through the <a href="/contact">contact page</a>.</p>

<p class="small muted">${REVIEWED_NOTE}</p>
`,
  };
}

function buildContact() {
  const d = 'How to reach the person who maintains Astraea, and where to report a wrong calculation.';
  return {
    path: '/contact', title: 'Contact | Astraea', description: d,
    trail: [{ label: 'Astraea', path: '/astrology' }, { label: 'Contact' }],
    body: `
<p class="eyebrow">Contact</p>
<h1>Contact</h1>
<p class="lede">Astraea is maintained by one person. The fastest route for anything technical is the public repository, where an issue can be tracked and closed.</p>

<h2>Report a bug or a wrong calculation</h2>
<p>Open an issue at <a href="https://github.com/Abdulroqeeb19/astraea/issues" rel="noopener">github.com/Abdulroqeeb19/astraea/issues</a>. A useful report includes the birth date, time, place and house system you used, plus the value you expected and where you got it. That is enough to reproduce a chart and compare it with an independent ephemeris.</p>

<h2>Everything else</h2>
<p>Questions about the digest, a payment or a bank transfer that is waiting can also go through the repository. Include the email address used for the digest, or the transfer reference, so the record can be found. Never send card details: no one needs them and they are never stored here.</p>

<h2>What is not offered</h2>
<p>There is no personal consultation service, no reading by email, and no support telephone line. The app's assistant answers questions about the site and about the chart on your screen while you are in the app.</p>

<p class="small muted">${REVIEWED_NOTE}</p>
`,
  };
}

/* ------------------------------------------------------------------ */
/* dispatch                                                            */
/* ------------------------------------------------------------------ */
function buildCorrections(site) {
  const d = 'Every published change to the written copy, with the commit and date that made it, and how to report something that is wrong.';
  const rows = CONTENT_STAMP.entries.map((e) => `<tr>
    <td><a href="${site.sameAs[0]}/commit/${e.hash}"><code>${esc(e.hash)}</code></a></td>
    <td>${esc(e.date)}</td>
    <td>${esc(e.subject)}</td>
  </tr>`).join('');
  return {
    path: '/corrections',
    title: 'Corrections and Changelog | Astraea',
    description: d,
    jsonLd: [articleSchema(site, { path: '/corrections', headline: 'Corrections and changelog', description: d, published: '2026-11-30', modified: UPDATED })],
    trail: [{ label: 'Astraea', path: '/astrology' }, { label: 'Corrections' }],
    body: `
<p class="eyebrow">Trust</p>
<h1>Corrections and changelog</h1>
<p class="lede">The written copy has one review date, taken from the last commit that changed it. This page is generated from the same history, so a change to a reading or a claim appears here with the commit that made it.</p>

${keyFacts('How this page is made', [
    `Reviewed date: ${REVIEWED_LABEL}, from commit ${CONTENT_STAMP.commit}.`,
    'The list below is the recent git history of the content files, generated by scripts/content-stamp.mjs.',
    'A correction to a number also has to pass the accuracy and copy tests, or the build fails.',
    'If a claim here is wrong, open an issue on the repository or use the contact page. That is a bug, not a matter of taste.',
  ])}

<h2>Recent content commits</h2>
<div class="card scroll">
<table>
  <caption>Commits that changed the written content, newest first.</caption>
  <thead><tr><th>Commit</th><th>Date</th><th>Change</th></tr></thead>
  <tbody>${rows || '<tr><td colspan="3">No content history is available in this checkout.</td></tr>'}</tbody>
</table>
</div>
<p>Full history: <a href="${site.sameAs[0]}/commits/main">${site.sameAs[0].replace('https://github.com/', 'github.com/')}/commits/main</a>. The accuracy numbers and their test are linked from the <a href="/methodology">methodology page</a>.</p>
` ,
  };
}

const FAQ_RISK = [
  { q: 'Does the risk calendar predict a win?', a: 'No. It ranks days and hours by traditional electional rules applied to a computed event chart. It does not know the result of a draw, a match or an investment, and it says so on the page.' },
  { q: 'Does timing change the odds of a lottery or a bet?', a: 'No. A draw and a match carry the odds they carry. The calendar ranks the moment you act; it does not change the game. Chance games have a negative expected return over time whatever the hour.' },
  { q: 'How is each day scored?', a: 'The day is sampled hour by hour from 08:00 to 23:00 local time at the chosen place. Each sample is judged from its own event chart, and the day carries the score of its best hour. A clean block is a run of consecutive hours scoring 50 or above with the Moon not void of course.' },
  { q: 'Is the risk calendar included with Best dates?', a: 'No. They are separate one-time unlocks, each tied to one chart. Best dates searches a range at 20-minute steps; the risk calendar ranks a month at hourly steps and then points at the hours worth refining.' },
  { q: 'Why does the month use hourly samples instead of 20-minute steps?', a: 'A month at 20-minute steps is thousands of event charts and takes seconds on a phone. The hour is enough to rank a day and find its block, and Best dates refines a single day at 20-minute steps when the exact minute matters.' },
];

function buildRiskCalendar() {
  const d = 'A month of days and hours ranked for investment, lottery, casino and sports bets, computed from the event chart at your place.';
  return {
    path: '/risk-calendar',
    title: 'Risk Calendar for Investment and Betting | Astraea',
    description: d,
    jsonLd: [faqSchema(FAQ_RISK)],
    trail: [{ label: 'Astraea', path: '/astrology' }, { label: 'Risk calendar' }],
    body: `
<p class="eyebrow">Risk calendar</p>
<h1>Days and hours for money at risk</h1>
<p class="lede">A month at a glance for investment, lottery and lotto, casino play and sports bets. Each day is scored from the chart of its own hours at the place you choose, so the month ranks the days and points at the block of hours worth using.</p>

${keyFacts('How the month is built', [
    'Four matters are scored separately: an investment, a lottery or lotto ticket, a casino session, and a sports bet.',
    'Each day is sampled hour by hour from 08:00 to 23:00 local time at the chosen place, and every sample is judged from its own event chart.',
    'The number in a cell is the score of the day\'s best hour. The time under it is the cleanest block of consecutive hours scoring 50 or above.',
    'The rules are the ones Best dates uses: the Moon and its applying aspects, the Ascendant and its ruler, the house of the matter, the planetary hour, and transits to your own chart.',
    'A month is computed once and kept, so changing month or matter does not recalculate the sky.',
  ])}

<h2>What a day cell tells you</h2>
<p>Every day carries a score from 0 to 100 and a colour from one scale. Strong is 70 and above, Workable is 50 to 69, and Weak is under 50. The same scale is used by the cell, the legend and the badge on the selected day, so a 62 reads Workable everywhere.</p>
<p>The time under the score is the cleanest block of qualifying hours, or the single best hour when no two hours run together. A block asks for consecutive hours at 50 or above with the Moon not void of course. The selected day says which case applied, the Moon sign, phase and percentage lit, the ruler of its best hour, and any structural warnings.</p>
<p>Above the grid, three cards name the best day, the best block and the weakest day of the month. The best block is the highest average among the qualifying runs, not simply the longest.</p>

<h2>How the four matters are judged</h2>
<ul>
  <li><b>Investment.</b> The second house of money, with Jupiter and Venus as significators and a waxing Moon for a beginning.</li>
  <li><b>Lottery and lotto.</b> The fifth house of speculation and play, with Jupiter for the gain and the Moon for the fluctuation of fortune, and no void-of-course Moon.</li>
  <li><b>Casino play.</b> The fifth house again, with Jupiter and Venus, a settled Moon and a strong ruler of that house.</li>
  <li><b>Sports bet.</b> The fifth house, with Mars for the contest and an unafflicted Jupiter for the return.</li>
</ul>
<p>The engine scores a moment. It does not pick a number, a team or a stock, and it is not given any information about them.</p>

<h2>Why the month is hourly</h2>
<p>Best dates scores 20-minute steps over a range of up to 62 days, which is the right resolution for one decision. A month at that resolution is thousands of event charts and takes seconds on a phone, so the calendar samples hourly to rank the days quickly. When a day matters, Best dates refines it. The two are separate unlocks, and the calendar says so where it links across.</p>

<h2>What it does not claim</h2>
<p>It is a timing aid, not a forecast of a return. Draws and matches carry the odds they carry, and chance games have a negative expected return over time; no hour changes that. An investment decision also needs the numbers, the terms and your own judgement. Nothing here is financial advice, and the <a href="/terms">terms of use</a> say the same.</p>

<h2>What it costs</h2>
<p>The risk calendar is a one-time unlock per chart. The live price is shown in the app before a checkout opens, there is no subscription and nothing renews. The rest of the app, including the calendar, the sky events and the playbook, stays free and needs no account.</p>

<div class="cta"><a class="btn" href="/">Open Astraea</a><a class="btn ghost" href="/methodology">Read the method</a></div>

${faqBlock(FAQ_RISK, 'Risk calendar questions')}
`,
  };
}

const STATIC = {
  '/corrections': buildCorrections,
  '/astrology': buildHub,
  '/natal-chart': buildNatalChart,
  '/natal-chart/how-to-read-your-birth-chart': buildHowToRead,
  '/horoscope': buildHoroscopeIndex,
  '/ephemeris': buildEphemeris,
  '/ephemeris/retrogrades': buildRetrogrades,
  '/forecast': buildForecast,
  '/numerology': buildNumerology,
  '/risk-calendar': buildRiskCalendar,
  '/daily-digest': buildDigest,
  '/about': buildAbout,
  '/methodology': buildMethodology,
  '/editorial-policy': buildEditorial,
  '/privacy': buildPrivacy,
  '/terms': buildTerms,
  '/contact': buildContact,
};

/**
 * The page object for a path, or null when the Worker should not answer it.
 * `site` carries the origin this request is being served on. It defaults to the
 * request's own origin, which is the same fallback the Worker uses.
 */
export function pageFor(path, url, site = siteAt(url.origin)) {
  const page = build(path, url, site);
  return page ? { ...page, site } : null;
}

function build(path, url, site) {
  if (path === '/numerology/life-path-number') return buildLifePath(url, site);
  if (STATIC[path]) return STATIC[path](site);
  const m = /^\/horoscope\/([a-z]+)$/.exec(path);
  if (m) {
    const index = SIGN_KEYS.indexOf(m[1]);
    if (index >= 0) return buildSignAt(m[1], index, site);
  }
  return null;
}

/** Every path this module can render, for the sitemap and for tests. */
export function htmlPaths() {
  return [
    ...Object.keys(STATIC),
    '/numerology/life-path-number',
    ...SIGN_KEYS.map(signPath),
  ];
}

export function renderPage(page) {
  return layout(page);
}
