/**
 * The playbook, as data.
 *
 * The on-screen playbook and the PDF a reader sends to a client must say the
 * same thing, so both are rendered from this one builder. Keep it free of DOM
 * and of app state: it takes a computed natal chart and the current sky and
 * returns plain strings.
 */
import {
  SIGNS, PLANETS, HOUSES, ASPECT_MEANING, placementReading, aspectReading,
  dignityOf, bodyName, MODALITY_TEXT, ordinal,
} from '../data/content.js';
import { inSignParts } from '../astro/astronomy.js';

const pad = (n) => String(n).padStart(2, '0');

const degOf = (lon) => {
  const p = inSignParts(lon);
  return `${p.deg}°${pad(p.min)}'`;
};

export function buildPlaybook(natal, sky) {
  const asc = SIGNS[Math.floor(natal.asc / 30)];
  const sun = natal.placements.find((p) => p.body === 'Sun');
  const saturn = natal.placements.find((p) => p.body === 'Saturn');
  const chiron = natal.placements.find((p) => p.body === 'Chiron');
  const lilith = natal.placements.find((p) => p.body === 'Lilith');

  const rules = [];
  rules.push(`Your ${asc.name} Ascendant means you are met first as ${asc.keyword}. Lead with it, then let the ${SIGNS[sun.sign].name} Sun do the deeper work.`);
  rules.push(`Saturn in ${SIGNS[saturn.sign].name}, ${ordinal(saturn.house)} house: the lesson is ${SIGNS[saturn.sign].keyword} inside ${HOUSES[saturn.house - 1].theme}. Say no to one thing there every week.`);
  rules.push(`Chiron in ${SIGNS[chiron.sign].name}: the wound runs through ${SIGNS[chiron.sign].keyword}. Do not perform healed; teach from the scar instead.`);
  rules.push(`Lilith in ${SIGNS[lilith.sign].name}, ${ordinal(lilith.house)} house: your refusal lives here. When you feel shame about ${SIGNS[lilith.sign].keyword}, check whose rule you swallowed.`);
  rules.push(`Dominant element ${natal.balance.dominantElement}, dominant mode ${natal.balance.dominantModality} - ${MODALITY_TEXT[natal.balance.dominantModality]}.`);

  const placements = natal.placements.map((p) => {
    const r = placementReading(p.body, p.sign, p.house);
    const dig = dignityOf(p.body, p.sign);
    const hits = sky?.hits?.filter((h) => h.natalPoint === p.body) || [];
    const fortune = p.body === 'Fortune'
      ? ` Cast for a ${natal.dayChart ? 'day' : 'night'} chart${natal.dayChart ? ' (Ascendant + Moon - Sun)' : ' (Ascendant + Sun - Moon)'}.`
      : '';
    return {
      body: p.body,
      name: bodyName(p.body),
      glyph: PLANETS[p.body].glyph,
      signName: SIGNS[p.sign].name,
      house: p.house,
      pos: `${degOf(p.lon)} | ${ordinal(p.house)} house${dig ? ` | ${dig}` : ''}${p.retro ? ' | retrograde at birth' : ''}`,
      reading: `${r.line} ${r.detail}${fortune}`,
      gift: `${PLANETS[p.body].gift}${PLANETS[p.body].retrograde && p.retro ? ` Retrograded at birth: ${PLANETS[p.body].retrograde}` : ''}`,
      do: r.do.slice(0, 3),
      dont: r.dont.slice(0, 3),
      now: hits.map((h) => `${h.transit} ${h.aspect.name.toLowerCase()}`),
    };
  });

  const aspects = natal.aspects
    .filter((a) => ['conjunction', 'opposition', 'trine', 'square', 'sextile'].includes(a.key))
    .slice(0, 12)
    .map((a) => {
      const r = aspectReading(a.a, a.b, a);
      return {
        glyph: a.glyph,
        color: a.color,
        key: a.key,
        name: `${bodyName(a.a)} ${a.name.toLowerCase()} ${bodyName(a.b)}`,
        orb: `${a.orb.toFixed(1)}° orb | ${a.exactness > 0.7 ? 'exact' : a.exactness > 0.4 ? 'strong' : 'wide'}`,
        line: r.line,
        gift: r.gift,
        friction: r.friction,
        do: ASPECT_MEANING[a.key].do,
        dont: ASPECT_MEANING[a.key].dont,
      };
    });

  return { asc, sun, rules, placements, aspects };
}
