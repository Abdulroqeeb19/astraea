/* ============================================================
   ASTRAEA - deep placement readings
   Ten dimensions for one placement: function, style, arena,
   ruler, element, sect, aspects, dignity, dispositors, practice.
   ============================================================ */

import { SIGNS, PLANETS, HOUSES, ASPECT_MEANING, bodyName, ordinal } from './content.js';
import { placementCondition } from '../astro/dignity.js';

const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

const ELEMENT_LINE = {
  fire: 'Fire wants movement: it acts first and understands afterwards.',
  earth: 'Earth wants substance: it trusts what can be built, held or counted.',
  air: 'Air wants distance: it thinks, compares and puts things into words.',
  water: 'Water wants contact: it remembers, absorbs and reads the undercurrent.',
};

const MODE_LINE = {
  cardinal: 'Cardinal signs begin. The first move is the natural move.',
  fixed: 'Fixed signs hold. Once chosen, the position is hard to move.',
  mutable: 'Mutable signs adapt. The shape changes with the conditions.',
};

const POLARITY = (sign) => (sign % 2 === 0 ? 'yang - outspoken, projective, outward-facing' : 'yin - receptive, containing, inward-facing');

const dimsFor = (natal, p) => {
  const sign = SIGNS[p.sign] || SIGNS[0];
  const planet = PLANETS[p.body] || { keyword: bodyName(p.body).toLowerCase(), gift: '' };
  const house = HOUSES[(p.house || 1) - 1] || HOUSES[0];
  const cond = placementCondition(natal, p);
  const label = bodyName(p.body);

  const touching = (natal.aspects || [])
    .filter((a) => a.a === p.body || a.b === p.body)
    .sort((a, b) => b.exactness - a.exactness)
    .slice(0, 3);

  const aspectText = touching.length
    ? touching.map((a) => {
      const other = a.a === p.body ? a.b : a.a;
      const meaning = ASPECT_MEANING[a.key] || {};
      return `${a.name} ${bodyName(other)} (${a.orb.toFixed(1)}°): ${meaning.gift || 'a working contact'}`;
    }).join(' ')
    : 'No major aspect touches this point, so it acts on its own terms - quietly and without much interference.';

  const ruler = `Chart ruler and dispositor chain: ${cond.dispositor}, reached through ${cond.chain.chain.map((c) => `${bodyName(c.from)}->${bodyName(c.to)}`).join(', ')}${cond.chain.loop ? ' (the chain loops rather than settling)' : ` (settling in ${bodyName(cond.chain.final)})`}.`;

  return {
    ruler,
    dims: [
      {
        label: 'Function',
        text: `${label} carries ${planet.keyword}. ${planet.gift || ''}`.trim(),
      },
      {
        label: 'Style',
        text: `In ${sign.name}, that function works through ${sign.keyword}: ${sign.essence}.`,
      },
      {
        label: 'Arena',
        text: `The ${ordinal(p.house || 1)} house puts it in ${house.theme}. What happens here is visible in that department of life, not in the abstract.`,
      },
      {
        label: 'Ruler',
        text: ruler,
      },
      {
        label: 'Element',
        text: `${cap(sign.element)}: ${ELEMENT_LINE[sign.element] || ''} ${MODE_LINE[sign.modality] || ''}`.trim(),
      },
      {
        label: 'Polarity',
        text: `The ${sign.name} degree is ${POLARITY(p.sign)}. ${cond.sect === 'neutral' ? 'This point takes no sect.' : `By sect it is ${cond.sect}.`}`,
      },
      {
        label: 'Aspects',
        text: aspectText,
      },
      {
        label: 'Condition',
        text: `${cond.essentialLabel}. ${cond.notes.length ? cap(cond.notes.join('; ')) + '.' : 'No condition notes beyond its placement.'}`,
      },
      {
        label: 'Reception',
        text: cond.receptions.length
          ? cond.receptions.map((r) => cap(r.label)).join('. ') + '.'
          : 'No mutual reception - this point is not being hosted by another planet in return.',
      },
      {
        label: 'Practice',
        text: `Do: ${house.do[0]}. And let ${sign.do[0].toLowerCase()}. Don\'t: ${house.dont[0]}.`,
      },
    ],
  };
};

/** Ten dimensions plus a one-line dispositor summary for one natal placement. */
export function placementDepth(natal, p) {
  return dimsFor(natal, p);
}
