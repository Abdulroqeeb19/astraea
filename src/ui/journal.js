/* Journal: mark whether a coloured day actually played out, then read the tally.
   Everything lives in this browser, keyed to the exact chart it was marked against. */

const KEY = 'cosmoryth.journal.v1';
const COLORS = ['green', 'yellow', 'red'];
const LABEL = { green: 'Favorable', yellow: 'Mixed', red: 'Challenging' };
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ASK = {
  green: 'Green said attempt, ask, begin. Did it deliver?',
  yellow: 'Mixed said thin veil, proceed with care. Was it?',
  red: 'Red said withhold, do not launch. Did it hold?',
};
const YES = {
  green: 'Yes - it delivered',
  yellow: 'Yes - mixed as marked',
  red: 'Yes - it held',
};
const NO = {
  green: 'No - it fizzled',
  yellow: 'No - clear, or blocked',
  red: 'No - it went through',
};

/* ------------------------------------------------------------------ */
/* storage                                                             */
/* ------------------------------------------------------------------ */
/** A chart's identity: same birth data, same journal. Recast the chart and you get a fresh one. */
export function profileKey(p) {
  return [p.name || '', p.date || '', p.time || '',
    Number(p.lat).toFixed(3), Number(p.lon).toFixed(3), p.houseSystem || 'placidus'].join('|');
}

function readAll() {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch { return {}; }
}

function writeAll(all) {
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* storage full or blocked */ }
}

/** Every marked day for this chart, as { iso: entry }. */
export function entriesFor(profile) {
  const all = readAll();
  return all[profileKey(profile)] || {};
}

function save(profile, entries) {
  const all = readAll();
  const key = profileKey(profile);
  if (entries && Object.keys(entries).length) all[key] = entries;
  else delete all[key];
  if (Object.keys(all).length) writeAll(all);
  else {
    try { localStorage.removeItem(KEY); } catch { /* storage blocked */ }
  }
}

export function record(profile, fields, verdict, note) {
  const entries = entriesFor(profile);
  entries[fields.iso] = {
    iso: fields.iso,
    color: fields.color,
    score: Number(fields.score),
    verdict: verdict === 'missed' ? 'missed' : 'played',
    note: String(note || '').slice(0, 400),
    at: new Date().toISOString(),
  };
  save(profile, entries);
  return entries;
}

export function forget(profile, iso) {
  const entries = entriesFor(profile);
  delete entries[iso];
  save(profile, entries);
  return entries;
}

export function clearAll(profile) {
  save(profile, {});
  return {};
}

/** Remove the journal for every chart in this browser. Used when the account is deleted. */
export function clearAllCharts() {
  try { localStorage.removeItem(KEY); } catch { /* storage blocked */ }
}

/* ------------------------------------------------------------------ */
/* tally                                                               */
/* ------------------------------------------------------------------ */
export function summarise(entries) {
  const list = Object.values(entries || {});
  const out = { total: list.length, hits: 0, rate: null, byColor: {} };
  for (const c of COLORS) out.byColor[c] = { marked: 0, hits: 0, rate: null };
  for (const e of list) {
    const b = out.byColor[e.color];
    if (!b) continue;
    b.marked += 1;
    if (e.verdict === 'played') { b.hits += 1; out.hits += 1; }
  }
  for (const c of COLORS) {
    const b = out.byColor[c];
    b.rate = b.marked ? b.hits / b.marked : null;
  }
  out.rate = out.total ? out.hits / out.total : null;
  return out;
}

const pct = (v) => (v == null ? '-' : `${Math.round(v * 100)}%`);
const dateLabel = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS_SHORT[m - 1]} ${y}`;
};

/* ------------------------------------------------------------------ */
/* the card under a day                                                */
/* ------------------------------------------------------------------ */
export function journalCard(day, entry, canMark) {
  const color = day.color;
  const pillCls = color === 'green' ? 'green' : color === 'yellow' ? 'amber' : 'red';
  const marked = entry ? entry.verdict : null;

  const body = !canMark
    ? `<p class="small muted journal-idle">This day has not happened yet. Come back when it is over and mark how it went.</p>`
    : `
      <p class="small journal-ask">${esc(ASK[color])}</p>
      <div class="journal-choices">
        <button type="button" class="btn sm ${marked === 'played' ? 'primary' : 'ghost'}" data-journal="played" aria-pressed="${marked === 'played'}">${esc(YES[color])}</button>
        <button type="button" class="btn sm ${marked === 'missed' ? 'primary' : 'ghost'}" data-journal="missed" aria-pressed="${marked === 'missed'}">${esc(NO[color])}</button>
      </div>
      <textarea class="journal-note" id="journal-note" rows="2" maxlength="400"
        placeholder="Optional: one line on what actually happened">${esc(entry?.note || '')}</textarea>
      <div class="journal-foot">
        ${entry ? `<span class="journal-saved">Marked ${dateLabel(entry.iso)}</span>` : '<span class="journal-saved">Not marked yet</span>'}
        <button type="button" class="linkish" data-journal-save ${entry ? '' : 'hidden'}>Save note</button>
        <button type="button" class="linkish" data-journal-remove ${entry ? '' : 'hidden'}>Remove mark</button>
      </div>`;

  return `
  <div class="card journal-card" id="journal-card"
    data-iso="${esc(day.iso)}" data-color="${esc(color)}" data-score="${day.score}" data-label="${esc(LABEL[color])}">
    <div class="card-head">
      <div class="card-title">Journal<small>did the day play out?</small></div>
      <span class="pill ${pillCls}">${day.score} | ${esc(LABEL[color])}</span>
    </div>
    ${body}
  </div>`;
}

export function wireJournal(root, { profile, onChange }) {
  const fields = {
    iso: root.dataset.iso,
    color: root.dataset.color,
    score: root.dataset.score,
  };
  const note = () => root.querySelector('#journal-note')?.value || '';

  const paint = () => onChange();

  root.querySelectorAll('[data-journal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      record(profile, fields, btn.dataset.journal, note());
      paint();
    });
  });

  root.querySelector('[data-journal-save]')?.addEventListener('click', () => {
    const entry = entriesFor(profile)[fields.iso];
    if (!entry) return;
    record(profile, fields, entry.verdict, note());
    paint();
  });

  root.querySelector('[data-journal-remove]')?.addEventListener('click', () => {
    forget(profile, fields.iso);
    paint();
  });
}

/* ------------------------------------------------------------------ */
/* the journal view                                                    */
/* ------------------------------------------------------------------ */
export function journalView(profile, entries) {
  const list = Object.values(entries || {}).sort((a, b) => (a.iso < b.iso ? 1 : -1));
  const s = summarise(entries);

  if (!list.length) {
    return `
    <p class="eyebrow">Journal | reflection</p>
    <h1 style="margin-bottom:8px">A diary of coloured days</h1>
    <p class="muted" style="max-width:720px;margin-bottom:22px">Every green, yellow and red day can be marked once it is over. This page is a personal record for reflection. It counts your own notes by colour for this chart. It does not test or prove any claim.</p>
    <div class="card journal-empty">
      <div class="journal-empty-mark"></div>
      <h3>Nothing marked yet</h3>
      <p class="small muted">Open the Calendar, pick a day that has already passed, and answer one question in the Journal card. Use it to notice your own patterns, not to score the method.</p>
      <p class="small muted">Your marks stay in this browser only. You can download them as a CSV file or delete them at any time.</p>
      <button class="btn primary" data-view="calendar">Go to the calendar</button>
    </div>`;
  }

  const rows = COLORS.map((c) => {
    const b = s.byColor[c];
    const w = b.rate == null ? 0 : Math.round(b.rate * 100);
    return `<div class="journal-bar">
      <span class="jb-name ${c}">${LABEL[c]}</span>
      <span class="jb-track"><i class="${c}" style="width:${b.marked ? Math.max(3, w) : 0}%"></i></span>
      <span class="jb-value">${b.marked ? `${b.hits} of ${b.marked} marked as it went` : 'not marked'}</span>
    </div>`;
  }).join('');

  const rowsHtml = list.map((e) => `
    <div class="journal-row">
      <span class="jr-date">${dateLabel(e.iso)}</span>
      <span class="pill ${e.color === 'green' ? 'green' : e.color === 'yellow' ? 'amber' : 'red'}">${e.score} | ${LABEL[e.color] || e.color}</span>
      <span class="jr-verdict ${e.verdict === 'played' ? 'hit' : 'miss'}">${e.verdict === 'played' ? 'Played out' : 'Did not'}</span>
      <span class="jr-note">${esc(e.note || '-')}</span>
      <button type="button" class="linkish" data-journal-forget="${esc(e.iso)}">Remove</button>
    </div>`).join('');

  const thin = s.total < 7;
  const headline = `${s.hits} of ${s.total} marked ${s.total === 1 ? 'day' : 'days'} went as the colour suggested`;

  return `
    <p class="eyebrow">Journal | reflection</p>
    <h1 style="margin-bottom:8px">A diary of coloured days</h1>
    <p class="muted" style="max-width:720px;margin-bottom:22px">Your own record of whether green delivered, yellow felt thin and red resisted, tallied by colour for this exact chart. This is a reflection diary only. It is not a test of the method, and a small tally says more about your week than about the sky. Your marks stay in this browser. Nothing here is sent anywhere.</p>

    <div id="journal-view" data-profile="${esc(profileKey(profile))}">
    <div class="card">
      <div class="journal-hero">
        <div class="jh-num">${s.total}</div>
        <div>
          <div class="hero-label">${headline}</div>
          <p class="small muted" style="margin-top:6px;max-width:58ch">${thin
            ? `Keep marking if it is useful to you. Under seven days this is a few notes, not a pattern.`
            : `Read this as a prompt to look back on your own week. A tally is not proof of anything.`}</p>
        </div>
      </div>
      <div class="journal-bars">${rows}</div>
      <p class="small muted">Storage: your journal is saved in this browser only, keyed to this chart. Download a copy or delete it below. Cleaning this browser's site data also removes it.</p>
      <div class="journal-actions">
        <button type="button" class="btn ghost sm" data-journal-export>Download as CSV</button>
        <button type="button" class="linkish" data-journal-clear>Delete the whole journal</button>
      </div>
    </div>

    <div class="card" style="margin-top:18px">
      <div class="card-head">
        <div class="card-title">Every marked day<small>${s.total} ${s.total === 1 ? 'entry' : 'entries'} | newest first</small></div>
      </div>
      <div class="journal-rows">${rowsHtml}</div>
    </div>
    </div>

    <p class="tiny muted" style="margin-top:16px;max-width:820px;line-height:1.75">Scores are frozen at the moment you marked them, so a later recast cannot rewrite your record. Be as willing to mark a miss as a hit. A diary that only agrees with itself is not useful for reflection.</p>`;
}

function toCsv(entries) {
  const head = 'date,colour,score,verdict,note';
  const esc2 = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = Object.values(entries)
    .sort((a, b) => (a.iso < b.iso ? -1 : 1))
    .map((e) => [e.iso, e.color, e.score, e.verdict === 'played' ? 'played out' : 'did not', e.note].map(esc2).join(','));
  return [head, ...lines].join('\n');
}

export function wireJournalView(root, { profile, onChange }) {
  root.querySelector('[data-journal-export]')?.addEventListener('click', () => {
    const blob = new Blob([toCsv(entriesFor(profile))], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cosmoryth-journal.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  root.querySelector('[data-journal-clear]')?.addEventListener('click', () => {
    if (!window.confirm('Delete every journal mark for this chart? This cannot be undone.')) return;
    clearAll(profile);
    onChange();
  });

  root.querySelectorAll('[data-journal-forget]').forEach((btn) => {
    btn.addEventListener('click', () => {
      forget(profile, btn.dataset.journalForget);
      onChange();
    });
  });
}
