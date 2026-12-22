/* Numerology - Pythagorean system, kept in the same house style as the astrology. */

const LETTERS = {
  a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, g: 7, h: 8, i: 9,
  j: 1, k: 2, l: 3, m: 4, n: 5, o: 6, p: 7, q: 8, r: 9,
  s: 1, t: 2, u: 3, v: 4, w: 5, x: 6, y: 7, z: 8,
};
const VOWELS = new Set(['a', 'e', 'i', 'o', 'u']);

/*
 * The letter rule, stated once so the page and the calculator cannot drift:
 *
 * - A name is folded to the basic Latin letters below. Diacritics are removed
 *   (Zoe with a diaeresis is Z-o-e); a few letters that NFKD does not split are
 *   mapped by hand (ss, ae, oe, o-slash, d-stroke, eth, thorn, l-stroke).
 * - Anything that is not one of the 26 letters is skipped: spaces, hyphens,
 *   apostrophes, digits.
 * - Y is a consonant here. Some systems count it as a vowel; this one does not,
 *   and the page says so.
 * - Master numbers are kept at every intermediate step, not only at the end:
 *   11, 22 and 33 are returned unreduced. 33 is kept, which many systems do not
 *   do.
 */
const FOLD = { '\u00df': 'ss', '\u00e6': 'ae', '\u0153': 'oe', '\u00f8': 'o', '\u0111': 'd', '\u00f0': 'd', '\u00fe': 'th', '\u0142': 'l' };

export function foldName(name) {
  return String(name ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split('')
    .map((ch) => FOLD[ch] ?? ch)
    .join('');
}

export function reduce(n, keepMasters = true) {
  while (n > 9) {
    if (keepMasters && (n === 11 || n === 22 || n === 33)) return n;
    n = String(n).split('').reduce((a, d) => a + Number(d), 0);
  }
  return n;
}

export function lettersSum(name, mode) {
  let sum = 0;
  for (const ch of foldName(name)) {
    if (!LETTERS[ch]) continue;
    const isVowel = VOWELS.has(ch);
    if (mode === 'vowels' && !isVowel) continue;
    if (mode === 'consonants' && isVowel) continue;
    sum += LETTERS[ch];
  }
  return sum;
}

/** Every reduction step, so a reader can check the arithmetic. */
export function reduceSteps(n, keepMasters = true) {
  if (!Number.isFinite(n) || n <= 0) return [];
  const steps = [n];
  let cur = n;
  while (cur > 9) {
    if (keepMasters && (cur === 11 || cur === 22 || cur === 33)) break;
    cur = String(cur).split('').reduce((a, d) => a + Number(d), 0);
    steps.push(cur);
  }
  return steps;
}

/**
 * Letter-by-letter working for the name on file. Returns every Latin letter
 * with its value, marks which letters count for the chosen mode, and keeps the
 * sum and the reduction steps. The same function feeds the page and the
 * tests, so the shown arithmetic cannot drift from the calculator.
 */
export function letterBreakdown(name, mode = 'all') {
  const letters = [];
  for (const ch of foldName(name)) {
    if (!LETTERS[ch]) continue;
    const vowel = VOWELS.has(ch);
    const used = mode === 'all' || (mode === 'vowels' && vowel) || (mode === 'consonants' && !vowel);
    letters.push({ ch, value: LETTERS[ch], vowel, used });
  }
  const counted = letters.filter((l) => l.used);
  const total = counted.reduce((s, l) => s + l.value, 0);
  return {
    name: String(name ?? ''),
    mode,
    letters,
    counted,
    total,
    reduced: total > 0 ? reduce(total) : null,
    steps: reduceSteps(total),
  };
}

export const PYTHAGOREAN = { ...LETTERS };

export const NUMBERS = {
  1: {
    title: 'The Initiator', keyword: 'agency',
    essence: 'a day for beginning, deciding and standing alone if needed.',
    do: ['Start the thing, send the message', 'Act on your own judgement'],
    dont: ['Wait for a committee', 'Confuse force with leadership'],
  },
  2: {
    title: 'The Diplomat', keyword: 'relationship',
    essence: 'a day for the other person, the partnership and the quiet yes.',
    do: ['Listen fully, collaborate', 'Sign what has already been agreed'],
    dont: ['Push a decision through alone', 'Take the criticism personally'],
  },
  3: {
    title: 'The Voice', keyword: 'expression',
    essence: 'a day for speaking, creating and being seen in good humour.',
    do: ['Create, present, socialise', 'Say the generous thing'],
    dont: ['Scatter across too many people', 'Talk instead of finishing'],
  },
  4: {
    title: 'The Builder', keyword: 'structure',
    essence: 'a day for foundations, paperwork and the unglamorous correction.',
    do: ['Fix, file, budget, repair', 'Do the work nobody will applaud'],
    dont: ['Expect inspiration to carry you', 'Rebuild what only needed a nail'],
  },
  5: {
    title: 'The Traveller', keyword: 'change',
    essence: 'a day of movement, surprise and useful instability.',
    do: ['Travel, pivot, meet someone new', 'Say yes to the detour'],
    dont: ['Sign a long lease in a restless mood', 'Burn a bridge for entertainment'],
  },
  6: {
    title: 'The Keeper', keyword: 'care',
    essence: 'a day for home, family, beauty and the duty of love.',
    do: ['Care for the household', 'Beautify the space you live in'],
    dont: ['Carry what belongs to someone else', 'Sacrifice and then resent it'],
  },
  7: {
    title: 'The Seeker', keyword: 'insight',
    essence: 'a day for study, solitude and the long view.',
    do: ['Read, research, retreat a little', 'Trust the quiet conclusion'],
    dont: ['Force a social performance', 'Make a public commitment you have not tested'],
  },
  8: {
    title: 'The Sovereign', keyword: 'power',
    essence: 'a day for money, authority and the results of your structure.',
    do: ['Negotiate the number, audit the system', 'Take responsibility visibly'],
    dont: ['Mix power with pride', 'Sign under pressure'],
  },
  9: {
    title: 'The Completer', keyword: 'release',
    essence: 'a day for endings, generosity and clearing the desk.',
    do: ['Finish, forgive, donate, archive', 'Close the loop'],
    dont: ['Start something that needs a fresh cycle', 'Hold a grudge through the door'],
  },
  11: {
    title: 'The Signal', keyword: 'intuition',
    essence: 'a master-number day: insight arrives faster than explanation.',
    do: ['Follow the hunch, make the connection', 'Speak the thing that unblocks others'],
    dont: ['Let the nervous system run the show', 'Dismiss the download as fantasy'],
  },
  22: {
    title: 'The Architect', keyword: 'manifestation',
    essence: 'a master-number day: the large plan becomes practical.',
    do: ['Build the structure behind the vision', 'Take the concrete step'],
    dont: ['Scale before the foundation is set', 'Hide in planning'],
  },
  33: {
    title: 'The Teacher', keyword: 'service',
    essence: 'a master-number day: the work is to hold and heal, not to win.',
    do: ['Teach, host, comfort', 'Use your visibility in service'],
    dont: ['Take on every burden in the room', 'Confuse martyrdom with love'],
  },
};

export const TONE = {
  1: 1, 2: 0.5, 3: 1, 4: 0, 5: 0.6, 6: 0.8, 7: -0.4, 8: 0, 9: 0.5, 11: 0.9, 22: 0.7, 33: 0.6,
};

function sumDigits(str) {
  return String(str).split('').reduce((a, d) => a + (Number(d) || 0), 0);
}

export function numerology(profile) {
  const { name = '', dateUTC, offset = 0, currentDate = new Date() } = profile;
  // Use the local (birth-offset) calendar date, not the UTC date.
  const local = new Date(dateUTC.getTime() + offset * 3600 * 1000);
  const y = local.getUTCFullYear(), m = local.getUTCMonth() + 1, d = local.getUTCDate();

  const lifePathRaw = sumDigits(`${m}${d}${y}`);
  const lifePath = reduce(lifePathRaw);
  const yearRaw = sumDigits(String(y));
  const monthReduced = reduce(m);
  const dayReduced = reduce(d);
  const yearReduced = reduce(y);
  const challenges = {
    first: Math.abs(monthReduced - dayReduced),
    second: Math.abs(dayReduced - yearReduced),
    third: Math.abs(monthReduced - yearReduced),
  };
  challenges.main = Math.abs(challenges.first - challenges.second);
  const rawSums = [lifePathRaw, lettersSum(name, 'all'), lettersSum(name, 'vowels'), lettersSum(name, 'consonants')].filter((n) => n > 0);
  const karmicDebts = [...new Set(rawSums.filter((n) => [13, 14, 16, 19].includes(n)))];

  /* A name with no Latin letters (or no vowels at all, such as Lynn) has no
     number rather than a zero, so the app can say it has none. */
  const sumOf = (mode) => {
    if (!name) return null;
    const total = lettersSum(name, mode);
    return total > 0 ? reduce(total) : null;
  };
  const expression = sumOf('all');
  const soul = sumOf('vowels');
  const personality = sumOf('consonants');
  const birthday = reduce(d);

  const nowLocal = new Date(currentDate.getTime() + offset * 3600 * 1000);
  const cy = nowLocal.getUTCFullYear(), cm = nowLocal.getUTCMonth() + 1, cd = nowLocal.getUTCDate();
  const personalYear = reduce(reduce(m) + reduce(d) + reduce(cy));
  const personalMonth = reduce(personalYear + reduce(cm));
  const personalDay = reduce(personalMonth + reduce(cd));

  return {
    lifePath, expression, soul, personality, birthday,
    personalYear, personalMonth, personalDay,
    birthDayNum: d,
    birthMonthNum: m,
    birthDay: d,
    birthMonth: m,
    birthYear: y,
    nameUsed: name,
    lifePathRaw,
    lifePathSteps: reduceSteps(lifePathRaw),
    challenges,
    challengeNumbers: challenges,
    karmicDebts,
    karmicDebtNumbers: karmicDebts,
    local,
    meanings: {
      lifePath: NUMBERS[lifePath],
      expression: expression ? NUMBERS[expression] : null,
      soul: soul ? NUMBERS[soul] : null,
      personality: personality ? NUMBERS[personality] : null,
      birthday: NUMBERS[birthday],
    },
  };
}

/**
 * The personal day for a calendar date. The birth month and birth day come from
 * the profile, never from the date being asked about, so the personal year is
 * the same figure the dashboard shows.
 */
export function numerologyForDay(n, dateLocal) {
  const currentMonth = dateLocal.getMonth() + 1;
  const currentDay = dateLocal.getDate();
  const currentYear = dateLocal.getFullYear();
  const birthDay = n.birthDay ?? n.birthDayNum;
  const birthMonth = n.birthMonth ?? n.birthMonthNum;
  const py = reduce(reduce(birthDay) + reduce(birthMonth) + reduce(currentYear));
  const pm = reduce(py + reduce(currentMonth));
  const pd = reduce(pm + reduce(currentDay));
  return { personalYear: py, personalMonth: pm, personalDay: pd, meaning: NUMBERS[pd] };
}

export function challengeNumbers(profile) {
  return numerology(profile).challenges;
}

export function karmicDebtNumbers(profile) {
  return numerology(profile).karmicDebts;
}

export function cycleNine(personalYear) {
  const cycle = [
    'Year 1 - seed. Begin the decade of your life you actually want.',
    'Year 2 - patience. Partnerships and quiet accumulation.',
    'Year 3 - expression. Visibility, creativity, social expansion.',
    'Year 4 - foundation. Work, structure, the unglamorous build.',
    'Year 5 - movement. Change, travel, the hinge of the cycle.',
    'Year 6 - responsibility. Home, love, family, service.',
    'Year 7 - interiority. Study, solitude, the long view.',
    'Year 8 - harvest. Money, authority, results.',
    'Year 9 - completion. Release, forgive, clear the ground.',
  ];
  return cycle[(personalYear - 1) % 9];
}
