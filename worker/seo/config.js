/**
 * One place for everything a search or AI crawler is told about the site.
 *
 * The public pages are rendered by the Worker from the same ephemeris modules
 * the app uses, so every horoscope, ephemeris table and forecast on the site is
 * computed rather than copied. Nothing in this file invents a fact about the
 * product: the copy describes the app as it is built.
 */

export const SITE = {
  name: 'Astraea',
  shortName: 'Astraea',
  tagline: 'Natal chart, current sky and cosmic calendar',
  description: 'Astraea casts a tropical natal chart in the browser from a birth date, time and place, then reads it against the live sky with a day-by-day calendar and an optional daily email digest.',
  locale: 'en',
  lang: 'en',
  themeColor: '#07060d',
  /* The only off-site profile that actually exists for this project. */
  sameAs: ['https://github.com/Abdulroqeeb19/astraea'],
  author: 'The Astraea project',
  appPath: '/',
};

/*
 * The origin every public URL is built from. It is not a constant: a deployment
 * that runs on a custom domain must publish canonicals, a sitemap and a feed on
 * that domain, not on the host this code was first written against.
 *
 * APP_URL is the deployment's own setting, so it wins. Without it the origin of
 * the request that is answering is used, which is the host the reader actually
 * visited and therefore the host a crawler reached.
 */

/**
 * A configured origin, in one clean form. `example.com`, `www.example.com`,
 * `https://example.com/` and `https://www.example.com/chart` all reduce to their
 * origin. A bare host gets https, because a deployment answers over https; an
 * explicit http:// (local development) is kept.
 *
 * Returns an empty string for anything that is not a usable http(s) origin, so
 * a typo in APP_URL falls back to the request host instead of publishing
 * `undefined` in a canonical.
 */
export function normalizeOrigin(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw) return '';
  let parsed;
  try {
    parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
  return parsed.origin;
}

export function siteOrigin(env, url) {
  const configured = normalizeOrigin(env && env.APP_URL);
  if (configured) return configured;
  if (!url || !url.origin) return '';
  return url.origin.replace(/\/+$/, '');
}

/**
 * The canonical host when the deployment names its domain in APP_URL.
 *
 * A custom domain usually answers on two names, `example.com` and
 * `www.example.com`, and only one of them should be canonical. This returns the
 * configured origin for the other name, and null in every case where no
 * redirect is safe:
 *   - the request already uses the canonical host;
 *   - APP_URL is not set, so the owner has not said which name is canonical;
 *   - the request is on a host unrelated to APP_URL, such as a preview URL or
 *     the original deployment host, which must keep working where it is.
 *
 * Redirecting only between the two names of the same domain means a deployment
 * attached at www.example.com never sends a visitor to an apex that does not
 * resolve, and one attached at the apex never sends a visitor to a www name it
 * does not own.
 */
export function canonicalHost(env, url) {
  const configured = normalizeOrigin(env && env.APP_URL);
  if (!configured || !url) return null;
  const canonical = new URL(configured);
  if (canonical.host === url.host) return null;
  const bare = (host) => host.toLowerCase().replace(/^www\./, '');
  if (!url.hostname || bare(url.hostname) !== bare(canonical.hostname)) return null;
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
    title: 'Astrology, Explained With Real Ephemeris Data | Astraea',
    description: 'Start here: what a natal chart is, how the current sky is calculated, and which parts of astrology Astraea actually computes instead of copying.',
  },
  {
    path: '/natal-chart', group: 'tools', priority: '0.95', changefreq: 'monthly',
    title: 'Free Natal Chart Calculator | Astraea',
    description: 'Cast a tropical natal chart from your birth date, time and place. Placements, houses, aspects and dignities, with a worked example chart you can read first.',
  },
  {
    path: '/natal-chart/how-to-read-your-birth-chart', group: 'learn', priority: '0.8', changefreq: 'monthly',
    title: 'How to Read Your Birth Chart | Astraea',
    description: 'A working order for reading a birth chart: the big three, then houses, aspects and dignities, with the questions to ask at each step.',
  },
  {
    path: '/horoscope', group: 'today', priority: '0.9', changefreq: 'daily',
    title: 'Daily Horoscope From Live Planetary Data | Astraea',
    description: 'Twelve sign horoscopes generated from the current planetary positions, not written in advance. Today, this week and this month for every sign.',
  },
  {
    path: '/ephemeris', group: 'today', priority: '0.9', changefreq: 'daily',
    title: 'Planetary Positions Today and This Month | Astraea',
    description: "Today's geocentric planetary longitudes, speeds and retrograde states, plus a day-by-day table for the rest of the month.",
  },
  {
    path: '/ephemeris/retrogrades', group: 'today', priority: '0.75', changefreq: 'daily',
    title: 'Retrograde Planets Right Now | Astraea',
    description: 'Which planets are retrograde today, how long each one lasts, and what the retrograde flag is actually measuring.',
  },
  {
    path: '/forecast', group: 'today', priority: '0.8', changefreq: 'daily',
    title: 'Current Sky Forecast and Transits | Astraea',
    description: 'The sky now: Moon sign and phase, void-of-course windows, active aspects between the moving planets and what each one presses on.',
  },
  {
    path: '/numerology', group: 'tools', priority: '0.7', changefreq: 'monthly',
    title: 'Numerology From Your Name and Birth Date | Astraea',
    description: 'Pythagorean numerology computed from your own name and birth date: life path, expression, soul urge, personality and personal year.',
  },
  {
    path: '/numerology/life-path-number', group: 'tools', priority: '0.75', changefreq: 'monthly',
    title: 'Life Path Number Calculator | Astraea',
    description: 'Enter a birth date to get the life path number, the arithmetic behind it and the reading for that number. No sign-up, nothing stored.',
  },
  {
    path: '/daily-digest', group: 'tools', priority: '0.6', changefreq: 'monthly',
    title: 'Daily Astrology Email Digest | Astraea',
    description: 'One email a day with your chart against the sky: the day colour, the deciding reason and the Moon. Double opt-in, one-click unsubscribe.',
  },
  {
    path: '/about', group: 'about', priority: '0.5', changefreq: 'yearly',
    title: 'About Astraea',
    description: 'Who builds Astraea, what the app does and does not claim, and how it is paid for.',
  },
  {
    path: '/methodology', group: 'about', priority: '0.6', changefreq: 'yearly',
    title: 'Methodology and Accuracy | Astraea',
    description: 'Tropical zodiac, apparent geocentric longitudes, Placidus houses with a Porphyry fallback, and the measured disagreement with the Swiss Ephemeris.',
  },
  {
    path: '/editorial-policy', group: 'about', priority: '0.5', changefreq: 'yearly',
    title: 'Editorial Policy | Astraea',
    description: 'How the written readings are produced, what is computed rather than written, and the rules that keep the copy honest.',
  },
  {
    path: '/privacy', group: 'legal', priority: '0.4', changefreq: 'yearly',
    title: 'Privacy and Birth Data | Astraea',
    description: 'Where a birth chart is calculated and stored, what the digest keeps, and what leaves your browser.',
  },
  {
    path: '/terms', group: 'legal', priority: '0.4', changefreq: 'yearly',
    title: 'Terms of Use | Astraea',
    description: 'The terms for using Astraea, including the entertainment disclaimer and the one-time unlock policy.',
  },
  {
    path: '/contact', group: 'legal', priority: '0.4', changefreq: 'yearly',
    title: 'Contact | Astraea',
    description: 'How to reach the person who maintains Astraea, and where to report a wrong calculation.',
  },
];

export const SIGN_KEYS = [
  'aries', 'taurus', 'gemini', 'cancer', 'leo', 'virgo',
  'libra', 'scorpio', 'sagittarius', 'capricorn', 'aquarius', 'pisces',
];

export const NAV = [
  { label: 'Age of the sky', links: [['/astrology', 'Astrology'], ['/natal-chart', 'Natal chart'], ['/horoscope', 'Horoscopes'], ['/ephemeris', 'Ephemeris']] },
  { label: 'The sky now', links: [['/forecast', 'Forecast'], ['/ephemeris/retrogrades', 'Retrogrades'], ['/numerology', 'Numerology']] },
  { label: 'The app', links: [['/', 'Open Astraea'], ['/daily-digest', 'Daily email']] },
];

export const signPath = (key) => `/horoscope/${key}`;
