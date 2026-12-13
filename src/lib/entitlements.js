/**
 * What this visitor has unlocked.
 *
 * The server is the authority: this module only asks it, shows the answer, and
 * sends the browser to Paystack when a feature is bought. The owner allowlist
 * and the paid features are decided in the Worker, never here.
 */
import { FEATURES, formatPrice } from './pricing.js';
import { bankPaySection, wireBankPay } from './transfers.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let snapshot = null;
let inflight = null;
/* True once a request for the account has failed. The header uses it to offer a
   retry instead of a skeleton that would never resolve. */
let failed = false;

/* The server's answer for one feature on one chart, keyed `${feature}|${key}`.
   The snapshot's unlock list is only a fast path: a paid view renders only after
   /api/entitlements/has has answered yes for that exact chart. A visitor who
   edits the page's JavaScript no longer decides what is paid. */
const owned = new Map();
const checking = new Map();

const COPY = {
  risk: {
    title: 'The risk calendar',
    intro: 'A month of days and hours ranked for money put at risk: investment, lottery and lotto, casino play and sports bets. Each day is judged from the event chart at your own place.',
  },
  analysis: {
    title: 'The chart underneath the chart',
    intro: 'What actually runs this chart: dominance, every placement in ten dimensions, all twelve houses, and the full dignity table.',
  },
  vocation: {
    title: 'Money and work',
    intro: 'Financial astrology, career intelligence and business timing, read from this chart against the current sky.',
  },
  election: {
    title: 'Find the date',
    intro: 'Search a date range for the moments that actually support what you are starting, and see why each one scored.',
  },
};

export function current() {
  return snapshot;
}

function devUnlock() {
  /* Development only: ?dev-unlock opens a paid view without a payment so its
     loading, error and success states can be exercised locally. Vite replaces
     import.meta.env.DEV with false in a production build, so the branch is not
     part of what ships and the URL cannot unlock anything on the live site. */
  return !!(import.meta.env?.DEV && new URLSearchParams(window.location.search).has('dev-unlock'));
}

/** Ask the Worker whether this account owns this feature on this chart. */
export function verifyOwnership(feature, key, onChange) {
  const id = `${feature}|${key}`;
  if (owned.has(id)) return Promise.resolve(owned.get(id));
  if (checking.has(id)) return checking.get(id);
  const promise = fetch(
    `/api/entitlements/has?feature=${encodeURIComponent(feature)}&chartKey=${encodeURIComponent(key)}`,
    { headers: { accept: 'application/json' }, credentials: 'same-origin' },
  )
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      const yes = !!(data && data.ok && data.owned === true);
      owned.set(id, yes);
      return yes;
    })
    .catch(() => { owned.set(id, false); return false; })
    .finally(() => {
      checking.delete(id);
      if (onChange) onChange();
    });
  checking.set(id, promise);
  return promise;
}

/**
 * 'owned' | 'not-owned' | 'checking'. Only an answer from the server counts as
 * owned; the cached snapshot merely decides whether asking is worthwhile.
 */
export function ownershipState(feature, key, onChange) {
  if (devUnlock()) return 'owned';
  const s = snapshot;
  if (!s) return 'not-owned';
  if (s.owner) return 'owned';
  /* Review mode: the Worker says every paid view is open to everyone. */
  if (s.freeAccess) return 'owned';
  const cached = (s.unlocks || []).some((u) => u.feature === feature && u.chartKey === key);
  if (!cached) return 'not-owned';
  const id = `${feature}|${key}`;
  if (!owned.has(id)) {
    verifyOwnership(feature, key, onChange);
    return 'checking';
  }
  return owned.get(id) ? 'owned' : 'not-owned';
}

export function unlocked(feature, key) {
  return ownershipState(feature, key) === 'owned';
}

export async function loadEntitlements(force = false) {
  if (force) owned.clear();
  if (snapshot && !force) return snapshot;
  if (inflight) return inflight;
  inflight = fetch('/api/entitlements', { headers: { accept: 'application/json' } })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (data && data.ok) { snapshot = data; failed = false; }
      else failed = true;
      return snapshot;
    })
    .catch(() => { failed = true; return snapshot; })
    .finally(() => { inflight = null; });
  return inflight;
}

export function signInHref() {
  const here = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  return `/auth/signin?returnTo=${encodeURIComponent(here || '/')}`;
}

/** The header's account control. */
export function accountSlot() {
  const s = snapshot;
  if (!s && failed) {
    /* The account request failed. Sign in stays reachable and the retry asks
       again, so one bad answer does not hide the control for the whole visit. */
    return `<span class="acct-failed" style="display:flex;gap:8px;align-items:center">
      <a class="btn ghost sm acct-signin" href="${signInHref()}">Sign in</a>
      <button type="button" class="linkish" data-retry-entitlements>Retry</button>
    </span>`;
  }
  if (!s) return '<span class="acct-loading skeleton" aria-hidden="true"></span>';
  if (!s.signedIn) {
    return `<a class="btn ghost sm acct-signin" href="${signInHref()}">Sign in</a>`;
  }
  const name = s.user?.name || s.user?.email || 'Account';
  /* A claim that is waiting is the one thing the owner must not miss, so the
     count is on the closed control and on the menu item. */
  const pending = Number(s.pendingTransfers) || 0;
  return `<details class="acct">
    <summary>
      <span class="acct-name">${esc(name)}</span>
      ${s.owner ? '<span class="chip gold acct-owner">Owner</span>' : ''}
      ${pending ? `<span class="acct-badge" title="${pending} bank transfer${pending === 1 ? '' : 's'} waiting">${pending}</span>` : ''}
    </summary>
    <div class="acct-menu">
      <p class="tiny muted">Signed in with email</p>
      ${s.user?.sub ? `<code class="acct-id" title="Your account id">${esc(s.user.sub)}</code>` : ''}
      ${s.owner ? `<button type="button" class="linkish acct-transfers" data-owner-transfers>Bank transfers${pending ? ` <b>${pending}</b>` : ''}</button>` : ''}
      ${s.owner ? '<button type="button" class="linkish acct-security" data-owner-security>Security</button>' : ''}
      <a class="linkish acct-settings" href="/settings">Settings</a>
      <form method="post" action="/auth/signout">
        <button type="submit" class="linkish">Sign out</button>
      </form>
    </div>
  </details>`;
}

/**
 * Shut the account menu from anywhere in the page.
 *
 * The menu is a <details> element, so the browser opens it and there is no
 * close event to hang this on. Two listeners on the document do the job: a
 * press outside the menu, and Escape. They stay on the document, so they keep
 * working after the header is repainted.
 */
export function wireAccountMenu(doc = document) {
  const menu = () => doc.querySelector('details.acct');

  const onPress = (event) => {
    const el = menu();
    if (!el || !el.hasAttribute('open')) return;
    /* A press inside the menu is one of its own controls, or the summary that
       closes it, so leave it alone. */
    if (event.target?.closest?.('details.acct')) return;
    el.removeAttribute('open');
  };
  doc.addEventListener('pointerdown', onPress, true);
  doc.addEventListener('click', onPress, true);

  doc.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' && event.key !== 'Esc') return;
    /* An open dialog owns Escape: it closes itself, not the menu behind it. */
    if (doc.querySelector('#modal-root .modal')) return;
    const el = menu();
    if (!el || !el.hasAttribute('open')) return;
    el.removeAttribute('open');
    el.querySelector('summary')?.focus();
  }, true);
}

/** The page shown in place of a paid view that this visitor has not bought. */
export function paywall(feature, key) {
  const f = FEATURES[feature];
  const copy = COPY[feature];
  const s = snapshot;
  const price = s?.prices?.[feature];
  const label = price?.label || formatPrice(f.amount);
  const claim = (s?.claims || []).find((c) => c.feature === feature && c.chartKey === key) || null;

  let action = '<div class="state state-loading"><span class="spinner"></span><span>Checking your account...</span></div>';
  if (s) {
    if (!s.signedIn) {
      action = `<a class="btn primary" href="${signInHref()}">Sign in to unlock</a>`;
    } else if (s.payments === 'paystack') {
      action = `<button class="btn primary" type="button" data-unlock="${feature}">Unlock for ${esc(label)}</button>`;
    } else if (s.bank) {
      action = '';
    } else {
      action = '<button class="btn primary" type="button" disabled>Checkout is not configured</button>';
    }
  }

  return `
    <div class="paywall">
      <p class="eyebrow">One-time unlock</p>
      <h1 style="margin-bottom:8px">${esc(copy.title)}</h1>
      <p class="muted" style="max-width:720px;margin-bottom:22px">${esc(copy.intro)}</p>
      <div class="card paywall-card">
        <div class="paywall-price">
          <span>${esc(label)}</span>
          <small>one time</small>
        </div>
        <ul class="paywall-list">
          <li>${esc(f.takes)}</li>
          <li>Unlocked on your Cosmoryth account, on any device.</li>
        </ul>
        ${action}
        ${s?.signedIn ? bankPaySection({ feature, priceLabel: label, bank: s.bank, claim }) : ''}
        <p class="subscribe-status" data-paywall-status role="status" aria-live="polite"></p>
        <input type="hidden" data-chart-key value="${esc(key || '')}" />
        <p class="tiny muted">Card, bank transfer and USSD open in Paystack's secure checkout. Only the payment is shared with Paystack.</p>
      </div>
    </div>`;
}

export function wirePaywall(root, key, rerender) {
  const btn = root.querySelector('[data-unlock]');
  const bank = root.querySelector('.bank-pay');
  const chartKey = key || root.querySelector('[data-chart-key]')?.value || '';

  if (bank) {
    wireBankPay(bank, {
      feature: bank.dataset.bankFeature,
      chartKey,
      onFiled: async () => { await loadEntitlements(true); rerender(); },
    });
  }
  if (!btn) return;
  const status = root.querySelector('[data-paywall-status]');

  btn.addEventListener('click', async () => {
    const feature = btn.dataset.unlock;
    const label = btn.textContent;
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    btn.textContent = 'Opening checkout...';
    if (status) { status.textContent = ''; status.className = 'subscribe-status'; }
    try {
      const res = await fetch('/api/paystack/initialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ feature, chartKey }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Checkout could not be opened.');
      if (data.already) {
        await loadEntitlements(true);
        rerender();
        return;
      }
      if (!data.authorizationUrl) throw new Error('Checkout did not return a payment page.');
      window.location.assign(data.authorizationUrl);
    } catch (err) {
      if (status) { status.textContent = err.message; status.className = 'subscribe-status err'; }
      btn.disabled = false;
      btn.removeAttribute('aria-busy');
      btn.textContent = label;
    }
  });
}

/**
 * Paystack returns to `/?paid=1&reference=...`. Ask the server to verify it,
 * then strip the payment parameters so a refresh cannot submit them again.
 */
export async function settleReturn() {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const reference = params.get('reference') || params.get('trxref');
  if (!reference) return false;

  let ok = false;
  try {
    const res = await fetch('/api/paystack/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reference }),
    });
    ok = res.ok;
  } catch { /* the webhook is the backstop */ }

  params.delete('reference');
  params.delete('trxref');
  params.delete('paid');
  const query = params.toString();
  window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
  await loadEntitlements(true);
  return ok;
}
