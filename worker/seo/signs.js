/**
 * Sign-specific copy for the horoscope pages.
 *
 * The astronomy on those pages is computed. This file holds the part that has
 * to be written: how each sign meets a day, and what to watch for when a
 * transit lands in its whole-sign house. Nothing here claims an outcome, a
 * prediction or a medical effect.
 *
 * Order matches SIGN_KEYS and the SIGNS array in src/data/content.js.
 */
export const SIGN_COPY = {
  aries: {
    stance: 'Aries starts before the plan is finished, because the first move is where it thinks. A slow sky is an invitation to begin anyway; a heavy one says pick the thing that matters.',
    watch: 'Watch the first hour: what Aries does before the day has a shape sets its tone.',
    focus: 'one beginning, made deliberately',
  },
  taurus: {
    stance: 'Taurus decides what is worth keeping, and can hold a position long enough for it to pay. A busy sky is noise to filter; a quiet one is room to finish.',
    watch: 'Watch what gets defended: stubbornness and principle feel identical from the inside.',
    focus: 'one thing finished rather than five started',
  },
  gemini: {
    stance: 'Gemini talks a day through, because information is how it settles. Scattered contacts suit it; a quiet day asks it to write instead of speak.',
    watch: 'Watch the volume: a full inbox is not progress and a quick answer is not a decision.',
    focus: 'one question asked out loud',
  },
  cancer: {
    stance: 'Cancer reads the room before joining it, working from atmosphere rather than agenda. A tense sky asks for privacy; a soft one brings appetite for company.',
    watch: 'Watch the withdrawal: going quiet is how Cancer protects itself, and it looks like agreement.',
    focus: 'one honest feeling named before acting',
  },
  leo: {
    stance: 'Leo wants a day witnessed, and is most useful when the work is shown to people who will look. It is least useful performing for a room that has left.',
    watch: 'Watch the audience: Leo gives generously when it is not auditioning, and overspends when it is.',
    focus: 'one piece of work shown to the right person',
  },
  virgo: {
    stance: 'Virgo trusts the correction it can make over the theory it cannot test. A fussy sky becomes method; a chaotic one becomes a list.',
    watch: 'Watch the standard: anxiety can turn into an audit of someone who did not ask.',
    focus: 'one small fix, completed',
  },
  libra: {
    stance: 'Libra decides by comparison until one side is fairer. Oppositions suit it; a day of pure agreement asks it to commit without a second opinion.',
    watch: 'Watch the postponement: Libra calls it keeping the peace, the other person calls it waiting.',
    focus: 'one decision made and said out loud',
  },
  scorpio: {
    stance: 'Scorpio goes to the root and will not settle for the surface account. Easy aspects can feel thin; hard ones can feel like the first honest conversation in weeks.',
    watch: 'Watch the test: Scorpio sometimes checks whether someone can be trusted by giving them a reason not to be.',
    focus: 'one thing said that has been withheld',
  },
  sagittarius: {
    stance: 'Sagittarius needs a horizon. Small details read as delay; movement reads as permission.',
    watch: 'Watch the promise: the yes is meant when given, and the deliverer is already somewhere else.',
    focus: 'one yes that can be kept',
  },
  capricorn: {
    stance: 'Capricorn asks what a day will cost and how long it will take. A fast sky tempts it to skip a step; a slow one lets it do the boring part properly.',
    watch: 'Watch the exhaustion: tiredness is evidence of effort, not of progress.',
    focus: 'one next step reduced to something doable today',
  },
  aquarius: {
    stance: 'Aquarius steps back far enough to see the system, warmer than it looks and more stubborn than it admits. Fixed energy suits a principle; change suits a redesign.',
    watch: 'Watch the exit: distance keeps Aquarius fair, and sometimes unavailable.',
    focus: 'one principle named and acted on',
  },
  pisces: {
    stance: 'Pisces absorbs a day first and sorts it later, with no reliable wall between its mood and the room. A loud sky needs a quiet shore; a soft one is good working weather.',
    watch: 'Watch the rescue: Pisces will carry a feeling that was never its job.',
    focus: 'one thing made without judging it yet',
  },
};

/**
 * Ruling planet per sign, modern ruler first with the traditional one where the
 * two differ. The app prints the chart ruler from the rising sign; this table is
 * only for the sign pages.
 */
export const SIGN_RULER = {
  aries: 'Mars',
  taurus: 'Venus',
  gemini: 'Mercury',
  cancer: 'Moon',
  leo: 'Sun',
  virgo: 'Mercury',
  libra: 'Venus',
  scorpio: 'Pluto, with Mars as the traditional ruler',
  sagittarius: 'Jupiter',
  capricorn: 'Saturn',
  aquarius: 'Uranus, with Saturn as the traditional ruler',
  pisces: 'Neptune, with Jupiter as the traditional ruler',
};

/** Plain-language house themes, one line each, counted from the sign. */
export const HOUSE_THEME = [
  'how you begin and how you look on arrival',
  'money you earn, things you own and what you think you are worth',
  'speech, siblings, short trips and daily information',
  'home, family, the private base and where you retreat to',
  'romance, creativity, children and anything made for its own sake',
  'work, routine, service and the state of your body as a habit',
  'partnership, contracts, open enemies and the people you meet as equals',
  'shared money, debt, intimacy, death and what other people own',
  'travel, study, belief, publishing and the far horizon',
  'career, reputation, authority and what you are known for',
  'friends, groups, networks and the future you are aiming at',
  'solitude, dissolution, the unconscious and what happens behind the scenes',
];
