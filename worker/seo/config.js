/**
 * One place for everything a search or AI crawler is told about the site.
 *
 * The public pages are rendered by the Worker from the same ephemeris modules
 * the app uses, so every horoscope, ephemeris table and forecast on the site is
 * computed rather than copied. Nothing in this file invents a fact about the
 * product: the copy describes the app as it is built.
 */

export const SITE = {
  name: 'Cosmoryth',
  shortName: 'Cosmoryth',
  tagline: 'Your Universe. Your Rhythm.',
  description: 'Cosmoryth casts a tropical natal chart in the browser from a birth date, time and place, then reads it against the live sky with a day-by-day calendar and an optional daily email digest.',
  locale: 'en',
  lang: 'en',
  themeColor: '#F4EFE6',
  /* The only off-site profile that actually exists for this project. */
  sameAs: ['https://github.com/Abdulroqeeb19/astraea'],
  author: 'The Cosmoryth project',
  appPath: '/',
};

/*
 * The origin every public URL is built from. Nothing here is a constant: a
 * deployment on a custom domain publishes its canonicals, sitemap and feed on
 * that domain, not on the host this code was first written against.
 */

/** One clean origin from `example.com`, `www.example.com/`, or a full URL with a
    path. A bare host is read as https; a non-http(s) value becomes ''. */
function normalizeOrigin(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const explicitScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw);
  try {
    const url = new URL(explicitScheme ? raw : `https://${raw}`);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : '';
  } catch {
    return '';
  }
}

/** APP_URL when the deployment sets it, else the origin of this request. */
export function siteOrigin(env, url) {
  return normalizeOrigin(env?.APP_URL) || url?.origin || '';
}

/**
 * The configured origin for the other name of the same domain, or null.
 *
 * A domain answers on two names, `example.com` and `www.example.com`, and only
 * the configured one should be canonical, so the twin is redirected. Every
 * other host is left alone: a preview URL and the original deployment host keep
 * working, and a site attached only at www is never sent to an apex that does
 * not resolve. With no APP_URL no host is redirected at all.
 */
export function canonicalTwin(env, url) {
  const configured = normalizeOrigin(env?.APP_URL);
  if (!configured || !url) return null;
  const canonical = new URL(configured);
  const bare = (host) => host.replace(/^www\./, '');
  if (url.host === canonical.host || bare(url.host) !== bare(canonical.host)) return null;
  return canonical.origin;
}

/** SITE plus the origin for this request. Passed to every page and feed. */
export const siteAt = (origin) => ({ ...SITE, url: origin });

/*
 * The origin baked into index.html at build time. The app shell cannot know the
 * deployment's domain, so the Worker rewrites this string in the served HTML
 * when the deployment answers somewhere else. Keep it in step with the
 * canonical, og:url and twitter tags in index.html.
 */
export const BUILD_ORIGIN = 'https://astraea-project-hrsbi6.freebuff.site';

/* ------------------------------------------------------------------ */
/* crawlers                                                            */
/* ------------------------------------------------------------------ */
/* Every agent that may read the whole site. Editing this list is the only
   change needed to open or close the site to a bot: robots.txt is generated
   from it and the allow checks below read the same array.

   Search engines fetch a page to rank it. Answer engines fetch a page to quote
   it. Both are allowed, and neither is given anything a visitor cannot see. */
export const ALLOWED_AGENTS = [
  { agent: 'Googlebot', why: 'Google Search and Google AI Overviews' },
  { agent: 'Bingbot', why: 'Bing Search, which feeds several assistants' },
  { agent: 'DuckDuckBot', why: 'DuckDuckGo' },
  { agent: 'OAI-SearchBot', why: 'ChatGPT search index' },
  { agent: 'GPTBot', why: 'OpenAI model training crawl' },
  { agent: 'ChatGPT-User', why: 'ChatGPT fetching a page a person asked about' },
  { agent: 'PerplexityBot', why: 'Perplexity index' },
  { agent: 'ClaudeBot', why: 'Anthropic crawl' },
  { agent: 'Claude-User', why: 'Claude fetching a page on request' },
  { agent: 'Google-Extended', why: 'Gemini training and grounding control' },
  { agent: 'Applebot', why: 'Siri and Spotlight' },
  { agent: 'Amazonbot', why: 'Alexa answers' },
];

/* Crawlers that must not be served. Nothing here is required for the site to
   work, and SEO scrapers only add load. */
export const DISALLOWED_AGENTS = ['AhrefsBot', 'SemrushBot', 'MJ12bot', 'DotBot', 'PetalBot'];

/* Paths that are never public. The app itself lives at / and keeps a visitor's
   chart in localStorage, but the cookie-auth endpoints and the digest controls
   are not content. */
export const PRIVATE_PATHS = ['/api/', '/sec/'];

/* ------------------------------------------------------------------ */
/* routes                                                              */
/* ------------------------------------------------------------------ */
/* `group` drives the header navigation. `priority` and `changefreq` only feed
   the sitemap, which is generated from this array so a new page cannot be
   forgotten there. */
export const ROUTES = [
  {
    path: '/astrology', group: 'learn', priority: '1.0', changefreq: 'weekly',
    title: 'Astrology, Explained With Real Ephemeris Data | Cosmoryth',
    description: 'Start here: what a natal chart is, how the current sky is calculated, and which parts of astrology Cosmoryth actually computes instead of copying.',
  },
  {
    path: '/natal-chart', group: 'tools', priority: '0.95', changefreq: 'monthly',
    title: 'Free Natal Chart Calculator | Cosmoryth',
    description: 'Cast a tropical natal chart from your birth date, time and place. Placements, houses, aspects and dignities, with a worked example chart you can read first.',
  },
  {
    path: '/natal-chart/how-to-read-your-birth-chart', group: 'learn', priority: '0.8', changefreq: 'monthly',
    title: 'How to Read Your Birth Chart | Cosmoryth',
    description: 'A working order for reading a birth chart: the big three, then houses, aspects and dignities, with the questions to ask at each step.',
  },
  {
    path: '/horoscope', group: 'today', priority: '0.9', changefreq: 'daily',
    title: 'Daily Horoscope From Live Planetary Data | Cosmoryth',
    description: 'Twelve sign horoscopes from the current computed positions, with the interpretation written per sign. Today, this week and this month for every sign.',
  },
  {
    path: '/ephemeris', group: 'today', priority: '0.9', changefreq: 'daily',
    title: 'Planetary Positions Today and This Month | Cosmoryth',
    description: "Today's geocentric planetary longitudes, speeds and retrograde states, plus a day-by-day table for the rest of the month.",
  },
  {
    path: '/ephemeris/retrogrades', group: 'today', priority: '0.75', changefreq: 'daily',
    title: 'Retrograde Planets Right Now | Cosmoryth',
    description: 'Which planets are retrograde today, how long each one lasts, and what the retrograde flag is actually measuring.',
  },
  {
    path: '/forecast', group: 'today', priority: '0.8', changefreq: 'daily',
    title: 'Current Sky Forecast and Transits | Cosmoryth',
    description: 'The sky now: Moon sign and phase, void-of-course windows, active aspects between the moving planets and what each one presses on.',
  },
  {
    path: '/numerology', group: 'tools', priority: '0.7', changefreq: 'monthly',
    title: 'Numerology From Your Name and Birth Date | Cosmoryth',
    description: 'Pythagorean numerology computed from your own name and birth date: life path, expression, soul urge, personality and personal year.',
  },
  {
    path: '/numerology/life-path-number', group: 'tools', priority: '0.75', changefreq: 'monthly',
    title: 'Life Path Number Calculator | Cosmoryth',
    description: 'Enter a birth date to get the life path number, the arithmetic behind it and the reading for that number. No sign-up, nothing stored.',
  },
  {
    path: '/daily-digest', group: 'tools', priority: '0.6', changefreq: 'monthly',
    title: 'Daily Astrology Email Digest | Cosmoryth',
    description: 'One email a day with your chart against the sky: the day colour, the deciding reason and the Moon. Double opt-in, one-click unsubscribe.',
  },
  {
    path: '/about', group: 'about', priority: '0.5', changefreq: 'yearly',
    title: 'About Cosmoryth',
    description: 'Who builds Cosmoryth, what the app does and does not claim, and how it is paid for.',
  },
  {
    path: '/corrections', group: 'about', priority: '0.3', changefreq: 'weekly',
    title: 'Corrections and Changelog | Cosmoryth',
    description: 'Every published change to the written copy, with the commit and date that made it, and how to report something that is wrong.',
  },
  {
    path: '/methodology', group: 'about', priority: '0.6', changefreq: 'yearly',
    title: 'Methodology and Accuracy | Cosmoryth',
    description: 'Tropical zodiac, apparent geocentric longitudes, Placidus houses with a Porphyry fallback, and the measured disagreement with the Swiss Ephemeris.',
  },
  {
    path: '/editorial-policy', group: 'about', priority: '0.5', changefreq: 'yearly',
    title: 'Editorial Policy | Cosmoryth',
    description: 'How the written readings are produced, what is computed rather than written, and the rules that keep the copy honest.',
  },
  {
    path: '/privacy', group: 'legal', priority: '0.4', changefreq: 'yearly',
    title: 'Privacy and Birth Data | Cosmoryth',
    description: 'Where a birth chart is calculated and stored, what the digest keeps, and what leaves your browser.',
  },
  {
    path: '/terms', group: 'legal', priority: '0.4', changefreq: 'yearly',
    title: 'Terms of Use | Cosmoryth',
    description: 'The terms for using Cosmoryth, including the entertainment disclaimer and the one-time unlock policy.',
  },
  {
    path: '/contact', group: 'legal', priority: '0.4', changefreq: 'yearly',
    title: 'Contact | Cosmoryth',
    description: 'How to reach the person who maintains Cosmoryth, and where to report a wrong calculation.',
  },
];

export const REPO_URL = 'https://github.com/Abdulroqeeb19/astraea';

export const SIGN_KEYS = [
  'aries', 'taurus', 'gemini', 'cancer', 'leo', 'virgo',
  'libra', 'scorpio', 'sagittarius', 'capricorn', 'aquarius', 'pisces',
];

/* Public header groups. The labels match the app sections (Today, Chart,
   Timing, Numbers). Journal has no public page, so it appears in the footer
   only. The links stay on public pages. */
export const NAV = [
  {
    label: 'Today',
    links: [['/horoscope', 'Horoscope'], ['/forecast', 'Forecast'], ['/daily-digest', 'Daily email']],
  },
  {
    label: 'Chart',
    links: [['/natal-chart', 'Natal chart'], ['/natal-chart/how-to-read-your-birth-chart', 'How to read your birth chart']],
  },
  {
    label: 'Timing',
    links: [['/ephemeris', 'Ephemeris'], ['/ephemeris/retrogrades', 'Retrogrades']],
  },
  {
    label: 'Numbers',
    links: [['/numerology', 'Numerology'], ['/numerology/life-path-number', 'Life path number']],
  },
  { label: 'Learn', links: [['/astrology', 'Astrology']] },
];

export const signPath = (key) => `/horoscope/${key}`;
