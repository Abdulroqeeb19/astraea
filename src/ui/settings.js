/**
 * The settings view.
 *
 * Every card here calls a route the Worker owns: the account snapshot, the
 * profile name, the session list, the daily email, the export and the delete
 * routes. Appearance stays local to this browser. Nothing on the page promises
 * a save that does not happen.
 */
import { current as entitlementsNow, loadEntitlements, signInHref } from '../lib/entitlements.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const THEMES = [
  ['system', 'Follow this device'],
  ['light', 'Light'],
  ['dark', 'Dark'],
];

const DIGEST_LABEL = { active: 'On', pending: 'Check your inbox', off: 'Off' };

const dateLabel = (iso) => {
  const when = new Date(iso);
  return Number.isNaN(when.getTime())
    ? ''
    : when.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

/** Write a short result under a control. */
function say(el, text, kind = '') {
  if (!el) return;
  el.textContent = text;
  el.className = `subscribe-status${kind ? ` ${kind}` : ''}`;
}

function appearanceCard(theme) {
  return `<div class="card">
    <div class="card-head"><div class="card-title">Appearance<small>this browser only</small></div></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      ${THEMES.map(([key, label]) => `<button type="button" class="btn ${theme === key ? 'primary' : 'ghost'} sm" data-theme-choice="${key}" aria-pressed="${theme === key}">${label}</button>`).join('')}
    </div>
    <p class="small muted" style="margin:12px 0 0">The choice is saved in this browser, not on the account.</p>
  </div>`;
}

function profileCard(ent) {
  const user = ent.user || {};
  return `<div class="card" style="margin-bottom:18px">
    <div class="card-head">
      <div class="card-title">Profile<small>the name on this account</small></div>
      ${ent.owner ? '<span class="chip gold">Owner</span>' : ''}
    </div>
    <form data-profile-form novalidate style="display:grid;gap:10px;max-width:420px">
      <div class="field">
        <label for="set-name">Name</label>
        <input id="set-name" name="name" maxlength="80" autocomplete="name" value="${esc(user.name || '')}" />
        <span class="hint">Your chart name is set in Birth data. This is the account name.</span>
      </div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <button type="submit" class="btn primary sm">Save name</button>
        <span class="subscribe-status" data-profile-status role="status" aria-live="polite"></span>
      </div>
    </form>
    <div style="display:grid;gap:8px;margin-top:16px">
      <div>
        <div class="tiny muted">Email</div>
        <div data-email-value>${esc(user.email || 'not set')}</div>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:8px">
          <button type="button" class="btn ghost sm" data-email-open>Change email</button>
          <span class="subscribe-status" data-email-status role="status" aria-live="polite"></span>
        </div>
        <div data-email-box style="display:none;margin-top:12px">
          <form data-email-form novalidate style="display:grid;gap:10px;max-width:420px">
            <div class="field" data-email-step="address">
              <label for="set-email">New email address</label>
              <input id="set-email" name="email" type="email" autocomplete="email" maxlength="254" />
              <span class="hint">We send a six-digit code to the new address. The old address gets a notice after the change.</span>
            </div>
            <div class="field" data-email-step="code" style="display:none">
              <label for="set-email-code">Code sent to <b data-email-target></b></label>
              <input id="set-email-code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" />
            </div>
            <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
              <button type="submit" class="btn primary sm">Send code</button>
              <button type="button" class="linkish" data-email-cancel>Cancel</button>
            </div>
          </form>
        </div>
      </div>
      <div><div class="tiny muted">Account id</div><div><code class="acct-id">${esc(user.sub || '')}</code></div></div>
    </div>
  </div>`;
}

function signInCard() {
  return `<div class="card" style="margin-bottom:18px">
    <div class="card-head"><div class="card-title">Sign in<small>password and sessions</small></div></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
      <a class="btn ghost sm" href="/auth/password">Set or change password</a>
      <form method="post" action="/auth/signout" style="margin:0">
        <button type="submit" class="linkish">Sign out</button>
      </form>
    </div>
    <p class="tiny muted" style="margin:12px 0 0">A new password signs out every other device.</p>
    <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--line-soft)">
      <div class="card-title" style="font-size:15px;margin-bottom:8px">Where you are signed in</div>
      <div data-sessions><p class="small muted" style="margin:0">Loading sessions...</p></div>
    </div>
  </div>`;
}

function digestCard(ent) {
  const state = DIGEST_LABEL[ent.digest] ? ent.digest : 'off';
  const on = state === 'active';
  const copy = on
    ? 'The daily email goes to the address on this account, one message each morning.'
    : state === 'pending'
      ? 'A confirmation link is waiting in your inbox. Open it and the daily email starts.'
      : 'One email each morning with the day, its colour and the reason behind it.';
  const pill = on ? 'green' : state === 'pending' ? 'amber' : '';
  return `<div class="card" style="margin-bottom:18px">
    <div class="card-head">
      <div class="card-title">Daily email<small>one message each morning</small></div>
      <span class="pill ${pill}">${DIGEST_LABEL[state]}</span>
    </div>
    <p class="small muted" style="margin:0 0 12px">${esc(copy)}</p>
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
      <button type="button" class="btn ${on ? 'ghost' : 'primary'} sm" data-digest="${on ? 'off' : 'on'}">${on ? 'Turn the daily email off' : 'Turn the daily email on'}</button>
      <span class="subscribe-status" data-digest-status role="status" aria-live="polite"></span>
    </div>
  </div>`;
}

function dataCard() {
  return `<div class="card" style="margin-bottom:18px">
    <div class="card-head"><div class="card-title">Your data<small>export and delete</small></div></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
      <a class="btn ghost sm" href="/api/me/export" download="cosmoryth-account.json">Download my data</a>
      <button type="button" class="btn ghost sm acct-delete" data-account-delete>Delete my account</button>
    </div>
    <p class="small muted" style="margin:12px 0 0">Deleting removes the account, every session, the digest subscription and every unlock. It also clears the chart and journal saved in this browser.</p>
    <p class="tiny muted" data-account-status role="status" aria-live="polite"></p>
  </div>`;
}

export function settingsView({ theme = 'system' } = {}) {
  const ent = entitlementsNow();
  const head = '<p class="eyebrow">Account</p><h1 style="margin-bottom:16px">Settings</h1>';

  if (!ent) {
    return `<div id="settings-view">${head}
      <div class="card">
        <p class="small muted" style="margin:0 0 12px">The account details did not load.</p>
        <button type="button" class="btn primary sm" data-retry-entitlements>Try again</button>
      </div>
      ${appearanceCard(theme)}
    </div>`;
  }

  if (!ent.signedIn) {
    return `<div id="settings-view">${head}
      <div class="card" style="margin-bottom:18px">
        <p class="muted" style="margin:0 0 14px">Sign in to see your account settings. The theme below works without an account.</p>
        <a class="btn primary" href="${signInHref()}">Sign in</a>
      </div>
      ${appearanceCard(theme)}
    </div>`;
  }

  return `<div id="settings-view">${head}
    ${profileCard(ent)}
    ${signInCard()}
    ${digestCard(ent)}
    ${dataCard()}
    ${appearanceCard(theme)}
  </div>`;
}

/** Fetch and paint the account's open sessions, with a button to end the rest. */
async function paintSessions(root) {
  const box = root.querySelector('[data-sessions]');
  if (!box) return;
  let data;
  try {
    const res = await fetch('/api/me/sessions', { headers: { accept: 'application/json' } });
    data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'The session list did not load.');
  } catch (err) {
    box.innerHTML = `<p class="small" style="margin:0;color:var(--red)">${esc(err.message)}</p>`;
    return;
  }

  const list = Array.isArray(data.sessions) ? data.sessions : [];
  const rows = list.map((s) => `<div style="display:flex;gap:10px;align-items:baseline;flex-wrap:wrap">
    <span class="small">${s.current ? 'This device' : 'Another device'}</span>
    <span class="tiny muted">signed in ${esc(dateLabel(s.createdAt))}, ends ${esc(dateLabel(s.expiresAt))}</span>
  </div>`).join('');

  box.innerHTML = `<div style="display:grid;gap:8px">${rows || '<p class="small muted" style="margin:0">No open sessions.</p>'}</div>
    ${data.others ? `<button type="button" class="btn ghost sm" data-revoke-sessions style="margin-top:12px">Sign out ${data.others} other device${data.others === 1 ? '' : 's'}</button>` : ''}
    <p class="subscribe-status" data-sessions-status role="status" aria-live="polite"></p>`;

  box.querySelector('[data-revoke-sessions]')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const status = box.querySelector('[data-sessions-status]');
    button.disabled = true;
    say(status, 'Signing out the other devices...');
    try {
      const res = await fetch('/api/me/sessions/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const answer = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(answer.error || 'That did not go through.');
      await paintSessions(root);
    } catch (err) {
      say(status, err.message, 'err');
      button.disabled = false;
    }
  });
}

/**
 * Wire the page. The theme buttons, the name form, the session list and the
 * daily email toggle all act in place, so the page does not jump.
 */
export function wireSettings(root, { setTheme, getProfile, refresh }) {
  root.querySelectorAll('[data-theme-choice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const choice = btn.dataset.themeChoice;
      setTheme(choice);
      root.querySelectorAll('[data-theme-choice]').forEach((other) => {
        const on = other.dataset.themeChoice === choice;
        other.setAttribute('aria-pressed', String(on));
        other.classList.toggle('primary', on);
        other.classList.toggle('ghost', !on);
      });
    });
  });

  const form = root.querySelector('[data-profile-form]');
  if (form) {
    const status = root.querySelector('[data-profile-status]');
    const button = form.querySelector('button[type="submit"]');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const input = form.elements.name;
      const name = String(input?.value || '').replace(/\s+/g, ' ').trim();
      if (!name) {
        say(status, 'Enter a name.', 'err');
        input?.focus();
        return;
      }
      if (button) button.disabled = true;
      say(status, 'Saving...');
      try {
        const res = await fetch('/api/me/profile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'The name was not saved.');
        /* The snapshot backs every later render, so refresh it, then update the
           header in place instead of re-rendering this page. */
        await loadEntitlements(true);
        const header = document.querySelector('.acct-name');
        if (header) header.textContent = name;
        say(status, 'Name saved.', 'ok');
      } catch (err) {
        say(status, err.message, 'err');
      } finally {
        if (button) button.disabled = false;
      }
    });
  }

  /* Email change: the address moves only after a code sent to it is typed,
     and the page keeps its place while that happens. */
  const emailForm = root.querySelector('[data-email-form]');
  if (emailForm) {
    const box = root.querySelector('[data-email-box]');
    const openButton = root.querySelector('[data-email-open]');
    const status = root.querySelector('[data-email-status]');
    const value = root.querySelector('[data-email-value]');
    const submit = emailForm.querySelector('button[type="submit"]');
    const addressStep = emailForm.querySelector('[data-email-step="address"]');
    const codeStep = emailForm.querySelector('[data-email-step="code"]');
    const target = emailForm.querySelector('[data-email-target]');
    const addressInput = emailForm.elements.email;
    const codeInput = emailForm.elements.code;
    let stage = 'address';
    let pending = '';

    const show = (step) => {
      stage = step;
      addressStep.style.display = step === 'address' ? '' : 'none';
      codeStep.style.display = step === 'code' ? '' : 'none';
      submit.textContent = step === 'code' ? 'Save new email' : 'Send code';
    };

    const close = () => {
      box.style.display = 'none';
      emailForm.reset();
      pending = '';
      show('address');
      say(status, '');
      openButton.focus();
    };

    openButton.addEventListener('click', () => {
      box.style.display = 'block';
      show('address');
      say(status, '');
      addressInput.focus();
    });
    emailForm.querySelector('[data-email-cancel]').addEventListener('click', close);

    emailForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (stage === 'address') {
        const email = String(addressInput?.value || '').trim();
        if (!email) {
          say(status, 'Enter the new email address.', 'err');
          addressInput?.focus();
          return;
        }
        submit.disabled = true;
        say(status, 'Sending the code...');
        try {
          const res = await fetch('/api/me/email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'The code was not sent.');
          pending = email;
          if (target) target.textContent = email;
          show('code');
          codeInput?.focus();
          /* A taken address gets no code and the same answer, so this hint has
             to fit every address. */
          say(status, 'We sent a code to the new address. If it does not arrive, that address may already be in use.', 'ok');
        } catch (err) {
          say(status, err.message, 'err');
        } finally {
          submit.disabled = false;
        }
        return;
      }

      const code = String(codeInput?.value || '').replace(/\D/g, '');
      if (code.length !== 6) {
        say(status, 'Enter the six-digit code from your email.', 'err');
        codeInput?.focus();
        return;
      }
      submit.disabled = true;
      say(status, 'Saving the new address...');
      try {
        const res = await fetch('/api/me/email/confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: pending, code }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'The address was not changed.');
        if (value) value.textContent = pending;
        pending = '';
        emailForm.reset();
        box.style.display = 'none';
        show('address');
        /* The snapshot still holds the old address, so refresh it for the rest
           of the page and the digest card. */
        await loadEntitlements(true);
        say(status, 'Email changed. We sent a notice to the old address.', 'ok');
      } catch (err) {
        say(status, err.message, 'err');
      } finally {
        submit.disabled = false;
      }
    });
  }

  paintSessions(root);

  const digestButton = root.querySelector('[data-digest]');
  if (digestButton) {
    const status = root.querySelector('[data-digest-status]');
    digestButton.addEventListener('click', async () => {
      const on = digestButton.dataset.digest === 'on';
      digestButton.disabled = true;
      say(status, on ? 'Sending the confirmation email...' : 'Saving...');
      try {
        const res = await fetch('/api/me/digest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ on, profile: getProfile ? getProfile() : null }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'That did not go through.');
        /* The card's pill and button carry the new state, so re-render. */
        if (refresh) await refresh();
      } catch (err) {
        say(status, err.message, 'err');
        digestButton.disabled = false;
      }
    });
  }
}
