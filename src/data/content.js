/* ============================================================
   ASTRAEA - shared astrological content
   Signs, planets, houses, aspects, moon phases, dignities and
   the small reading helpers every view imports.
   ============================================================ */

export const SIGNS = [
  {
    name: 'Aries', glyph: '♈', element: 'fire', modality: 'cardinal',
    keyword: 'momentum',
    essence: 'the part of you that moves before it is sure, and is right often enough to keep trusting the impulse',
    moonMood: 'impatient, direct, and quick to forget a slight once it has been answered',
    do: ['Start the thing you have been circling', 'Say the first sentence out loud', 'Move your body before you think'],
    dont: ['Mistake speed for direction', 'Pick a fight to feel alive'],
  },
  {
    name: 'Taurus', glyph: '♉', element: 'earth', modality: 'fixed',
    keyword: 'steadiness',
    essence: 'the appetite that knows what it likes and the patience to keep it, which is its own kind of intelligence',
    moonMood: 'slow, sensual, and unwilling to be hurried out of a good mood',
    do: ['Finish what is already half-built', 'Eat, walk, touch something real', 'Hold your price'],
    dont: ['Call stubbornness principle', 'Stay in a comfortable rut out of fear'],
  },
  {
    name: 'Gemini', glyph: '♊', element: 'air', modality: 'mutable',
    keyword: 'curiosity',
    essence: 'the mind that tries everything on for size and finds the truest thing in the comparing',
    moonMood: 'restless, talkative, and calmed by information rather than reassurance',
    do: ['Ask the question you have been swallowing', 'Write it down, send the message', 'Learn one small new thing'],
    dont: ['Confuse motion with progress', 'Say yes to everything at once'],
  },
  {
    name: 'Cancer', glyph: '♋', element: 'water', modality: 'cardinal',
    keyword: 'belonging',
    essence: 'the instinct that keeps a door open for the people it has decided are its own',
    moonMood: 'tender, protective, and reading the room long before anyone speaks',
    do: ['Feed someone, including yourself', 'Name the feeling before acting on it', 'Guard your private hours'],
    dont: ['Withdraw instead of asking', 'Let old hurt run the negotiation'],
  },
  {
    name: 'Leo', glyph: '♌', element: 'fire', modality: 'fixed',
    keyword: 'presence',
    essence: 'the part of you that is warmest when it is witnessed, and generous once it stops auditioning',
    moonMood: 'expansive, proud, and easily hurt by being taken for granted',
    do: ['Show the work to people who will look', 'Give praise as freely as you want it', 'Take up the space you already occupy'],
    dont: ['Perform for an audience that is not watching', 'Mistake attention for love'],
  },
  {
    name: 'Virgo', glyph: '♍', element: 'earth', modality: 'mutable',
    keyword: 'craft',
    essence: 'the attention that improves things quietly, one small correction at a time',
    moonMood: 'practical, exacting, and soothed by order in a visible place',
    do: ['Fix the small thing you keep noticing', 'Make the list and do the first item', 'Clean one surface completely'],
    dont: ['Let perfect stand in for finished', 'Turn anxiety into criticism of others'],
  },
  {
    name: 'Libra', glyph: '♎', element: 'air', modality: 'cardinal',
    keyword: 'balance',
    essence: 'the sense that decides by weighing, and is happiest when the table is fair on both sides',
    moonMood: 'social, diplomatic, and uneasy when a room is out of tune',
    do: ['Have the honest conversation kindly', 'Make the choice you have been postponing', 'Ask what the other person actually wants'],
    dont: ['Trade your position for peace', 'Decide by poll'],
  },
  {
    name: 'Scorpio', glyph: '♏', element: 'water', modality: 'fixed',
    keyword: 'depth',
    essence: 'the part of you that will not settle for the surface version and can bear what it finds underneath',
    moonMood: 'private, intense, and relieved when someone can hold the whole truth',
    do: ['Go to the root of the thing', 'Say the unspoken part', 'Protect your focus like a resource'],
    dont: ['Test people instead of trusting them', 'Hold a grudge as proof of loyalty'],
  },
  {
    name: 'Sagittarius', glyph: '♐', element: 'fire', modality: 'mutable',
    keyword: 'horizon',
    essence: 'the reach toward a wider map, and the faith that the map will make sense on the way',
    moonMood: 'restless, optimistic, and allergic to being boxed in',
    do: ['Take the trip, or plan it properly', 'Teach what you already know', 'Say the larger yes'],
    dont: ['Promise beyond your capacity', 'Use honesty as a blunt object'],
  },
  {
    name: 'Capricorn', glyph: '♑', element: 'earth', modality: 'cardinal',
    keyword: 'structure',
    essence: 'the long view that builds something real and refuses to be flattered out of the schedule',
    moonMood: 'reserved, responsible, and soft only behind a closed door',
    do: ['Do the boring part first', 'Ask for the title and the terms', 'Reduce the plan to one next step'],
    dont: ['Confuse exhaustion with virtue', 'Measure yourself only by output'],
  },
  {
    name: 'Aquarius', glyph: '♒', element: 'air', modality: 'fixed',
    keyword: 'perspective',
    essence: 'the distance that lets you see the system, and the stubbornness to keep believing it could be arranged better',
    moonMood: 'detached, principled, and warmer than it looks from across the room',
    do: ['Take the outsider view seriously', 'Join the group that thinks like you', 'Name the principle you are defending'],
    dont: ['Use detachment as an exit', 'Be different only to be different'],
  },
  {
    name: 'Pisces', glyph: '♓', element: 'water', modality: 'mutable',
    keyword: 'permeability',
    essence: 'the empathy that blurs the border between your feeling and the room, and the imagination that comes with it',
    moonMood: 'dreamy, absorbing, and in need of a quiet shore',
    do: ['Make something without judging it yet', 'Rest before you decide', 'Let the feeling pass through instead of around'],
    dont: ['Rescue someone to avoid yourself', 'Disappear instead of declining'],
  },
];

const SIGN = (name) => SIGNS.findIndex((s) => s.name === name);

export const PLANETS = {
  Sun: {
    glyph: '☉', keyword: 'identity and vitality',
    gift: 'The Sun says where you are meant to be seen and what you are here to become.',
    retrograde: 'The shine turned inward first - identity arrived through revision.',
  },
  Moon: {
    glyph: '☽', keyword: 'feeling and instinct',
    gift: 'The Moon says what safety feels like in the body, and what you do when nobody is watching.',
    retrograde: 'Instinct learned to check itself early; the body keeps its own memory.',
  },
  Mercury: {
    glyph: '☿', keyword: 'thinking and speech',
    gift: 'Mercury says how you learn, how you explain, and where the mind goes first.',
    retrograde: 'The mind ran ahead of the language at first - thinking is original but non-linear.',
  },
  Venus: {
    glyph: '♀', keyword: 'pleasure and value',
    gift: 'Venus says what you find beautiful, what you are willing to pay for, and how you love.',
    retrograde: 'Taste was formed from the inside out; pleasure is personal rather than inherited.',
  },
  Mars: {
    glyph: '♂', keyword: 'drive and appetite',
    gift: 'Mars says how you want, how you fight, and what makes the effort feel worth it.',
    retrograde: 'The engine starts quietly; anger and desire need a longer runway to surface.',
  },
  Jupiter: {
    glyph: '♃', keyword: 'growth and generosity',
    gift: 'Jupiter says where the door opens easily, and where you are asked to be bigger than your fear.',
    retrograde: 'Opportunity arrives through reflection and return rather than through the obvious route.',
  },
  Saturn: {
    glyph: '♄', keyword: 'limit and mastery',
    gift: 'Saturn says what you are here to build slowly, and what cannot be borrowed.',
    retrograde: 'Authority had to be earned without a template; the structure is built from the inside.',
  },
  Uranus: {
    glyph: '♅', keyword: 'freedom and disruption',
    gift: 'Uranus says where the rule breaks, and where you cannot be made to fit.',
    retrograde: 'The break with convention happened internally first - the surprise is private before it is public.',
  },
  Neptune: {
    glyph: '♆', keyword: 'dream and dissolution',
    gift: 'Neptune says where the edges soften, and what you can see only when you stop gripping.',
    retrograde: 'The vision arrives through retreat; the truth is felt before it is named.',
  },
  Pluto: {
    glyph: '♇', keyword: 'power and transformation',
    gift: 'Pluto says what has to die for the real thing to arrive, and where you refuse to be smaller.',
    retrograde: 'The deep change happened in the dark first; power is rebuilt rather than inherited.',
  },
  Chiron: {
    glyph: '⚷', keyword: 'the wound and the teaching',
    gift: 'Chiron says where you were made tender and where the tenderness becomes useful to others.',
  },
  Lilith: {
    glyph: '⚸', keyword: 'refusal and shadow',
    gift: 'Lilith says what you will not agree to, and where the shame you carry belongs to somebody else.',
  },
  Fortune: {
    glyph: '', keyword: 'the luck you can use',
    gift: 'The Part of Fortune says where the chart finds its ease - the place the body feels lucky.',
  },
  NorthNode: {
    glyph: '☊', keyword: 'the unfamiliar direction',
    gift: 'The North Node points at the growth that feels slightly wrong at first and becomes right later.',
  },
  SouthNode: {
    glyph: '☋', keyword: 'the well-worn habit',
    gift: 'The South Node names the competence you can fall back on, and should not live in.',
  },
  Ascendant: {
    glyph: 'AC', keyword: 'the way you are met',
    gift: 'The Ascendant is the door: how the world arrives at you and what they see before they know you.',
  },
  Midheaven: {
    glyph: 'MC', keyword: 'the public direction',
    gift: 'The Midheaven names the shape of your outward life - what you are known for when the work is done.',
  },
};

const BODY_LABEL = {
  Fortune: 'Part of Fortune',
  NorthNode: 'North Node',
  SouthNode: 'South Node',
};

export const bodyName = (body) => BODY_LABEL[body] || body;

export function ordinal(n) {
  const num = Number(n);
  const mod100 = num % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${num}th`;
  switch (num % 10) {
    case 1: return `${num}st`;
    case 2: return `${num}nd`;
    case 3: return `${num}rd`;
    default: return `${num}th`;
  }
}

export const HOUSES = [
  {
    title: 'First house - self and body',
    theme: 'identity, the body and the first impression you make',
    do: ['Begin something that carries your own name', 'Tend the body as the instrument it is'],
    dont: ['Let others define the terms of who you are'],
  },
  {
    title: 'Second house - substance and value',
    theme: 'money, resources and what you consider genuinely worth keeping',
    do: ['Take stock of what you actually own', 'Charge properly for your work'],
    dont: ['Spend to change your mood', 'Underestimate what you already have'],
  },
  {
    title: 'Third house - language and neighbourhood',
    theme: 'conversation, learning and the daily routes you travel',
    do: ['Have the conversation you keep rehearsing', 'Send the note, make the call'],
    dont: ['Gather facts to avoid deciding'],
  },
  {
    title: 'Fourth house - home and roots',
    theme: 'home, family and the private foundation underneath the rest',
    do: ['Make the space you live in feel like yours', 'Say the family thing out loud, gently'],
    dont: ['Retreat into the past instead of repairing the present'],
  },
  {
    title: 'Fifth house - play and creation',
    theme: 'creativity, romance and the things you make for the pleasure of making them',
    do: ['Make something with no useful purpose', 'Say yes to the playful invitation'],
    dont: ['Demand an audience for what is still a draft'],
  },
  {
    title: 'Sixth house - work and repair',
    theme: 'daily work, health and the routines that quietly decide everything',
    do: ['Fix the routine rather than the symptom', 'Do the small maintenance today'],
    dont: ['Turn care into control', 'Work through the warning the body is giving'],
  },
  {
    title: 'Seventh house - the other',
    theme: 'partnership, the mirror other people hold up, and the terms you negotiate',
    do: ['Have the fair conversation about terms', 'Let yourself be seen as clearly as you see'],
    dont: ['Give away your position to keep the peace'],
  },
  {
    title: 'Eighth house - depth and exchange',
    theme: 'shared resources, intimacy and the transformations you do not announce',
    do: ['Look at the thing you have been avoiding together', 'Read the fine print on what is shared'],
    dont: ['Confuse intensity with intimacy'],
  },
  {
    title: 'Ninth house - meaning and distance',
    theme: 'belief, study, travel and the bigger frame you put your life inside',
    do: ['Study the thing properly', 'Take the wider view before the next move'],
    dont: ['Mistake conviction for evidence'],
  },
  {
    title: 'Tenth house - work in the world',
    theme: 'vocation, public standing and what you are known for',
    do: ['Make the public move you have prepared for', 'Claim the title that matches the work'],
    dont: ['Accept a role that shrinks what you can do'],
  },
  {
    title: 'Eleventh house - the collective',
    theme: 'friends, allies and the future you are building with other people',
    do: ['Ask the group for what you need', 'Show up for someone else\'s project'],
    dont: ['Mistake belonging for agreement'],
  },
  {
    title: 'Twelfth house - the hidden',
    theme: 'rest, retreat, dream and the material you have not yet looked at',
    do: ['Give the withdrawal a shape and a deadline', 'Write down the dream before it evaporates'],
    dont: ['Disappear and call it healing'],
  },
];

export const ELEMENT_TEXT = {
  fire: 'fire - appetite, initiative and the will to begin',
  earth: 'earth - patience, substance and the will to finish',
  air: 'air - language, perspective and the will to connect',
  water: 'water - feeling, memory and the will to merge',
};

export const MODALITY_TEXT = {
  cardinal: 'cardinal - you start things and prefer the first move',
  fixed: 'fixed - you hold things and prefer to see them through',
  mutable: 'mutable - you adapt things and prefer to keep options open',
};

/** Chaldean order, starting Sunday. */
export const WEEKDAY_RULER = ['Sun', 'Moon', 'Mars', 'Mercury', 'Jupiter', 'Venus', 'Saturn'];

/** How the Moon's element meets the Sun's element. */
export const ELEMENT_COMPAT = {
  fire: { fire: 'same', air: 'friendly', earth: 'hard', water: 'steam' },
  earth: { earth: 'same', water: 'friendly', fire: 'hard', air: 'steam' },
  air: { air: 'same', fire: 'friendly', water: 'hard', earth: 'steam' },
  water: { water: 'same', earth: 'friendly', air: 'hard', fire: 'steam' },
};

export const DIGNITIES = {
  Sun: { domicile: [SIGN('Leo')], exalt: [SIGN('Aries')], detriment: [SIGN('Aquarius')], fall: [SIGN('Libra')] },
  Moon: { domicile: [SIGN('Cancer')], exalt: [SIGN('Taurus')], detriment: [SIGN('Capricorn')], fall: [SIGN('Scorpio')] },
  Mercury: { domicile: [SIGN('Gemini'), SIGN('Virgo')], exalt: [SIGN('Virgo')], detriment: [SIGN('Sagittarius'), SIGN('Pisces')], fall: [SIGN('Pisces')] },
  Venus: { domicile: [SIGN('Taurus'), SIGN('Libra')], exalt: [SIGN('Pisces')], detriment: [SIGN('Scorpio'), SIGN('Aries')], fall: [SIGN('Virgo')] },
  Mars: { domicile: [SIGN('Aries'), SIGN('Scorpio')], exalt: [SIGN('Capricorn')], detriment: [SIGN('Libra'), SIGN('Taurus')], fall: [SIGN('Cancer')] },
  Jupiter: { domicile: [SIGN('Sagittarius'), SIGN('Pisces')], exalt: [SIGN('Cancer')], detriment: [SIGN('Gemini'), SIGN('Virgo')], fall: [SIGN('Capricorn')] },
  Saturn: { domicile: [SIGN('Capricorn'), SIGN('Aquarius')], exalt: [SIGN('Libra')], detriment: [SIGN('Cancer'), SIGN('Leo')], fall: [SIGN('Aries')] },
  Uranus: { domicile: [SIGN('Aquarius')], exalt: [SIGN('Scorpio')], detriment: [SIGN('Leo')], fall: [SIGN('Taurus')] },
  Neptune: { domicile: [SIGN('Pisces')], exalt: [SIGN('Leo')], detriment: [SIGN('Virgo')], fall: [SIGN('Aquarius')] },
  Pluto: { domicile: [SIGN('Scorpio')], exalt: [SIGN('Aries')], detriment: [SIGN('Taurus')], fall: [SIGN('Libra')] },
};

const DIGNITY_LABEL = {
  domicile: 'Domicile',
  exaltation: 'Exaltation',
  detriment: 'Detriment',
  fall: 'Fall',
};

/** The strongest essential dignity a body holds in a sign, or null. */
export function dignityOf(body, sign) {
  const d = DIGNITIES[body];
  if (!d || sign == null) return null;
  if (d.domicile?.includes(sign)) return DIGNITY_LABEL.domicile;
  if (d.exalt?.includes(sign)) return DIGNITY_LABEL.exaltation;
  if (d.detriment?.includes(sign)) return DIGNITY_LABEL.detriment;
  if (d.fall?.includes(sign)) return DIGNITY_LABEL.fall;
  return null;
}

export const ASPECT_MEANING = {
  conjunction: {
    gift: 'two functions fused, so the one amplifies the other',
    friction: 'no distance between them - neither can be seen clearly on its own',
    do: 'Treat the pair as one instrument and aim it deliberately',
    dont: 'Try to separate them; work with the blend instead',
  },
  opposition: {
    gift: 'a working axis: you can see both ends and hold the tension',
    friction: 'a see-saw that pulls you to one extreme or the other',
    do: 'Find the third position that honours both sides',
    dont: 'Recruit people to one end of the axis',
  },
  trine: {
    gift: 'ease - the two functions cooperate without being asked',
    friction: 'so comfortable it can go unexamined and unused',
    do: 'Use the talent while it is available',
    dont: 'Assume flow means growth',
  },
  square: {
    gift: 'friction that produces real strength and a body of work',
    friction: 'an internal argument that keeps restarting',
    do: 'Act on the tension instead of waiting for it to resolve',
    dont: 'Blame the nearest person for an inside job',
  },
  sextile: {
    gift: 'an open door - an opportunity that needs a step from you',
    friction: 'easy to miss because it never insists',
    do: 'Take the small opening and follow it',
    dont: 'Wait for a louder invitation',
  },
  quincunx: {
    gift: 'an adjustment that keeps two incompatible things in the same life',
    friction: 'a nagging mismatch with no clean solution',
    do: 'Adapt the routine rather than the principle',
    dont: 'Force a resolution the chart does not offer',
  },
  semisextile: {
    gift: 'a quiet link between neighbouring concerns',
    friction: 'a low background buzz rather than a clear signal',
    do: 'Notice the adjacency and use it',
    dont: 'Build a whole decision on it',
  },
  semisquare: {
    gift: 'a small irritant that keeps you moving',
    friction: 'short-tempered friction that flares and passes',
    do: 'Channel it into a task with an end',
    dont: 'Let it pick the fight',
  },
  sesquiquadrate: {
    gift: 'pressure that matures into competence',
    friction: 'a recurring snag that interrupts progress',
    do: 'Name the pattern and shorten its life',
    dont: 'Pretend the snag is not there',
  },
};

export const MOON_PHASES = [
  {
    name: 'New Moon', glyph: '',
    reading: 'A dark sky and a clean slate - begin quietly, and keep the beginning to yourself for a few days',
    do: ['Set the intention', 'Plant something no one can see yet'],
    dont: ['Announce a plan that has no roots yet', 'Expect results today'],
  },
  {
    name: 'Waxing crescent', glyph: '',
    reading: 'The first light returns - the moment to take the first concrete step and protect the young idea',
    do: ['Make the first call', 'Gather the support you will need later'],
    dont: ['Judge the outcome by the first attempt', 'Let doubt hold the pen'],
  },
  {
    name: 'First quarter', glyph: '',
    reading: 'Half lit and under pressure - action is required, and the obstacle is the instruction',
    do: ['Push through the sticking point', 'Decide with the information you have'],
    dont: ['Mistake resistance for a verdict', 'Argue with the obstacle instead of working it'],
  },
  {
    name: 'Waxing gibbous', glyph: '',
    reading: 'Nearly full - refine and edit, because the shape is visible now and the details matter',
    do: ['Edit the thing properly', 'Ask for the hard feedback'],
    dont: ['Start something new in the final stretch'],
  },
  {
    name: 'Full Moon', glyph: '',
    reading: 'The sky is lit from end to end - the outcome arrives, and so does the feeling that was stored under it',
    do: ['Let the result be seen', 'Say the feeling out loud'],
    dont: ['Sign in the emotional peak', 'Pick a fight with the mirror'],
  },
  {
    name: 'Waning gibbous', glyph: '',
    reading: 'The light begins to leave - the work now is to share what was learned and to be generous with it',
    do: ['Teach what you now know', 'Thank the people who helped'],
    dont: ['Keep the insight as leverage'],
  },
  {
    name: 'Last quarter', glyph: '',
    reading: 'Half empty on purpose - release what has finished, even if it still looks good on paper',
    do: ['Close the loop', 'Cut the commitment that no longer fits'],
    dont: ['Hold on for the sake of the story'],
  },
  {
    name: 'Waning crescent', glyph: '',
    reading: 'A thin light before the dark - rest, review and make room for the next beginning',
    do: ['Sleep, walk, be unproductive on purpose', 'Review before you plan'],
    dont: ['Force a decision on an empty tank'],
  },
];

/* Phase naming lives in astro/lunar.js, derived from the elongation. The
   entries above are only the written readings; do not index them directly. */

/* ------------------------------------------------------------------ */
/* readings                                                            */
/* ------------------------------------------------------------------ */

const houseTheme = (house) => `the arena of ${HOUSES[(house || 1) - 1].theme}`;

export function placementReading(body, sign, house) {
  const S = SIGNS[sign] || SIGNS[0];
  const P = PLANETS[body] || { keyword: body.toLowerCase(), gift: '' };
  const H = HOUSES[(house || 1) - 1] || HOUSES[0];
  const label = bodyName(body);
  return {
    line: `${label} in ${S.name} puts ${P.keyword} in the ${ordinal(house || 1)} house - ${houseTheme(house)}.`,
    detail: `${S.essence.charAt(0).toUpperCase()}${S.essence.slice(1)}, and it does its work through ${H.theme}. ${P.gift}`,
    do: [
      `Let ${P.keyword.split(' and ')[0]} lead in ${S.keyword} mode`,
      ...S.do.slice(0, 2),
      ...H.do.slice(0, 1),
    ],
    dont: [
      ...S.dont.slice(0, 1),
      ...H.dont.slice(0, 1),
      `Push ${P.keyword.split(' and ')[0]} past what the ${S.name} style can carry`,
    ],
  };
}

export function aspectReading(a, b, asp) {
  const meaning = ASPECT_MEANING[asp?.key] || ASPECT_MEANING.conjunction;
  const A = PLANETS[a] || { keyword: a.toLowerCase() };
  const B = PLANETS[b] || { keyword: b.toLowerCase() };
  const aspectName = asp?.name ? asp.name.toLowerCase() : 'contacts';
  const orb = Number.isFinite(asp?.orb) ? asp.orb : null;
  const tightness = orb == null
    ? ''
    : orb <= 1 ? ' Exact, so it runs the chart.'
      : orb <= 3 ? ' Tight enough to be felt in daily life.'
        : ' Wide, so it colours rather than controls.';
  return {
    line: `${bodyName(a)} ${aspectName} ${bodyName(b)}: ${A.keyword} meets ${B.keyword}.${tightness}`,
    gift: meaning.gift,
    friction: meaning.friction,
  };
}
