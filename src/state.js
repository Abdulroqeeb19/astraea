// Shared, mutable app state. Every module imports this same object, so updates
// made in one place (compute, render, boot) are visible everywhere.
export const state = {
  profile: null,
  natal: null,
  num: null,
  sky: null,
  view: 'today',
  groupLast: {},
  liveOffset: null,
  dashboardPages: null,
  vocation: null,
  vocationSub: 'financial',
  cursor: null,
  selectedIso: null,
  month: null,
  events: null,
  eventFilter: 'all',
  eventQuery: '',
  eventPage: 1,
  analysis: 'overview',
  election: null,
  now: null,
  busy: false,
  casting: null,
  booting: false,
  dbPage: 0,
  journal: {},
  shared: false,
  nextMonth: null,
  dayZone: null,
  synastryB: null,
  synastryTarget: 'a',
};

export function resetState() {
  state.profile = null;
  state.natal = null;
  state.num = null;
  state.sky = null;
  state.view = 'today';
  state.groupLast = {};
  state.liveOffset = null;
  state.dashboardPages = null;
  state.vocation = null;
  state.vocationSub = 'financial';
  state.cursor = null;
  state.selectedIso = null;
  state.month = null;
  state.events = null;
  state.eventFilter = 'all';
  state.eventQuery = '';
  state.eventPage = 1;
  state.analysis = 'overview';
  state.election = null;
  state.now = null;
  state.busy = false;
  state.casting = null;
  state.booting = false;
  state.dbPage = 0;
  state.journal = {};
  state.shared = false;
  state.nextMonth = null;
  state.dayZone = null;
  state.synastryB = null;
  state.synastryTarget = 'a';
}

export const DEFAULT_PROFILE = {
  name: 'Alex Rivera',
  date: '1990-06-15',
  time: '14:32',
  offset: -4,
  lat: 40.7128,
  lon: -74.006,
  place: 'New York, NY',
  timezone: 'America/New_York',
  houseSystem: 'placidus',
  timeUnknown: false,
  sample: true,
};
