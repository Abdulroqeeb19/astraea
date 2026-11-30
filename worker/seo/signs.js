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
    stance: 'Aries meets a day by starting something before the plan is finished. The first move is where this sign thinks, so a slow sky reads as an invitation to begin anyway, and a heavy sky reads as a reason to pick the one thing that actually matters.',
    watch: 'Watch the first hour. Whatever Aries does before the day has a shape tends to set the tone for the rest of it.',
    focus: 'one beginning, made deliberately',
  },
  taurus: {
    stance: 'Taurus meets a day by deciding what is worth keeping. It is the sign that can hold a position long enough for it to pay, so a busy sky is noise to filter and a quiet sky is room to finish the thing already half-built.',
    watch: 'Watch what gets defended. Stubbornness and principle feel identical from the inside, and only the calendar tells them apart.',
    focus: 'one thing finished rather than five started',
  },
  gemini: {
    stance: 'Gemini meets a day by talking it through. Information is how this sign settles, so a day of scattered contacts suits it and a day of few contacts asks it to write instead of ask.',
    watch: 'Watch the volume. Gemini can mistake a full inbox for progress and a quick answer for a decision.',
    focus: 'one question asked out loud',
  },
  cancer: {
    stance: 'Cancer meets a day by reading the room before joining it. The sign works from atmosphere rather than agenda, so a tense sky shows up as a need for privacy and a soft sky shows up as appetite for company.',
    watch: 'Watch the withdrawal. Cancer protects itself by going quiet, which is easy to mistake for agreement.',
    focus: 'one honest feeling named before acting',
  },
  leo: {
    stance: 'Leo meets a day by wanting it witnessed. The sign is at its most useful when the work is shown to people who will actually look, and at its least useful when it performs for a room that has left.',
    watch: 'Watch the audience. Leo gives generously when it is not auditioning, and spends too much when it is.',
    focus: 'one piece of work shown to the right person',
  },
  virgo: {
    stance: 'Virgo meets a day by improving something small. The sign trusts the correction it can make over the theory it cannot test, so a fussy sky becomes method and a chaotic sky becomes a list.',
    watch: 'Watch the standard. Virgo can turn anxiety into criticism of a person who did not ask for the audit.',
    focus: 'one small fix, completed',
  },
  libra: {
    stance: 'Libra meets a day by weighing both sides until one of them is fairer. The sign decides by comparison, so a day of oppositions suits it and a day with only agreement asks it to commit without a second opinion.',
    watch: 'Watch the postponement. Libra calls it keeping the peace; the other person usually calls it waiting.',
    focus: 'one decision made and said out loud',
  },
  scorpio: {
    stance: 'Scorpio meets a day by going to the root. The sign will not settle for the surface account, so a day of easy aspects can feel thin and a day of hard ones can feel like the first honest conversation in weeks.',
    watch: 'Watch the test. Scorpio sometimes checks whether someone can be trusted by giving them a reason not to be.',
    focus: 'one thing said that has been withheld',
  },
  sagittarius: {
    stance: 'Sagittarius meets a day by widening the frame. The sign needs a horizon to aim at, so a day of small details reads as a delay and a day of movement reads as permission.',
    watch: 'Watch the promise. Sagittarius means it when it says yes and is already somewhere else when it needs to deliver.',
    focus: 'one yes that can be kept',
  },
  capricorn: {
    stance: 'Capricorn meets a day by asking what it will cost and how long it will take. The sign builds in seasons, so a fast sky tempts it to skip a step and a slow sky lets it do the boring part properly.',
    watch: 'Watch the exhaustion. Capricorn reads tiredness as evidence of effort, which is not the same as evidence of progress.',
    focus: 'one next step reduced to something doable today',
  },
  aquarius: {
    stance: 'Aquarius meets a day by stepping back far enough to see the system. The sign is warmer than it looks and more stubborn than it admits, so a day of fixed energy suits a principle and a day of change suits a redesign.',
    watch: 'Watch the exit. Aquarius uses distance to stay fair, and sometimes to stay unavailable.',
    focus: 'one principle named and acted on',
  },
  pisces: {
    stance: 'Pisces meets a day by absorbing it first and sorting it later. The sign has no reliable wall between its own mood and the room, so a loud sky needs a quiet shore and a soft sky is the best working weather it gets.',
    watch: 'Watch the rescue. Pisces will take on a feeling that was never its job to carry.',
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
