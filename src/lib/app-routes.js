/**
 * The address of every app view, in one list.
 *
 * The browser uses it to move between views and to read a deep link. The
 * Worker uses it to hand these paths to the app shell instead of answering
 * them with the public 404. Paths follow the section labels: /chart/analysis,
 * /timing/calendar, /numbers, /journal.
 */
export const APP_ROUTES = {
  today: '/today',
  chart: '/chart',
  analysis: '/chart/analysis',
  vocation: '/chart/money-and-work',
  playbook: '/chart/playbook',
  remedies: '/chart/remedies',
  synastry: '/chart/synastry',
  calendar: '/timing/calendar',
  events: '/timing/sky-events',
  election: '/timing/best-dates',
  numerology: '/numbers',
  journal: '/journal',
  settings: '/settings',
};

/** The pages inside Today, in pager order. The first one lives at /today. */
export const TODAY_SLUGS = ['today', 'transits', 'guidance', 'timing'];

/** The address of one Today page. Page 0 is /today. */
export const todayPath = (page = 0) => {
  const index = Math.max(0, Math.min(TODAY_SLUGS.length - 1, Number(page) || 0));
  return index === 0 ? '/today' : `/today/${TODAY_SLUGS[index]}`;
};

/** The Today page index for a path, or -1 when the path is not a Today page. */
export function todayPageAt(path) {
  const p = String(path || '').toLowerCase();
  if (p === '/today') return 0;
  if (!p.startsWith('/today/')) return -1;
  const index = TODAY_SLUGS.indexOf(p.slice('/today/'.length));
  return index > 0 ? index : -1;
}

/** True for every app view path the Worker must serve with the app shell. */
export function isAppPath(path) {
  const p = String(path || '').replace(/\/+$/, '') || '/';
  if (todayPageAt(p) >= 0) return true;
  return Object.values(APP_ROUTES).includes(p);
}
