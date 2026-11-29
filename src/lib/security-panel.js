/**
 * The owner's blocked-address list, in the browser.
 *
 * The Worker is the authority: this panel only lists what the abuse store
 * holds and asks the Worker to release an address. Every route here answers
 * 403 to anyone who is not on the owner allowlist.
 */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** How long is left on a block, in words. */
function left(iso) {
  const ms = new Date(iso).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return 'expired';
  const minutes = Math.ceil(ms / 60000);
  if (minutes < 60) return `${minutes} min left`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 48) return rest ? `${hours}h ${rest}m left` : `${hours}h left`;
  return `${Math.round(hours / 24)}d left`;
}

function row(item) {
  return `
    <div class="claim" data-blocked="${esc(item.ip)}">
      <div class="claim-top">
        <span class="claim-name claim-ip">${esc(item.ip)}</span>
        <span class="claim-amount">${esc(left(item.blockedUntil))}</span>
      </div>
      <div class="claim-meta">
        <span>${esc(item.strikes)} strike${Number(item.strikes) === 1 ? '' : 's'}</span>
        <span>Until <b>${esc(String(item.blockedUntil).replace('T', ' ').slice(0, 16))} UTC</b></span>
      </div>
      ${item.reason ? `<p class="claim-note">${esc(item.reason)}</p>` : ''}
      <div class="claim-actions">
        <button type="button" class="btn ghost sm" data-release>Release this address</button>
      </div>
    </div>`;
}

function list(items) {
  return items.length
    ? items.map(row).join('')
    : '<p class="small muted">No addresses are blocked. An address lands here after it crosses the strike threshold.</p>';
}

function panel(blocked, policy) {
  const p = policy || {};
  return `
    <p class="eyebrow">Owner</p>
    <h2 style="margin-bottom:6px">Security</h2>
    <p class="small muted" style="margin-bottom:8px">Addresses blocked for abuse. Releasing one clears its strikes and lets it back in straight away.</p>
    <p class="tiny muted" style="margin-bottom:16px">Policy: ${esc(p.strikes ?? 30)} strikes in ${esc(p.windowMinutes ?? 10)} minutes blocks an address for ${esc(p.blockHours ?? 24)} hours.</p>
    <p class="tiny muted" style="margin-bottom:14px" data-security-count>${blocked.length} blocked</p>
    <div class="claim-list" data-security-list>${list(blocked)}</div>
    <div class="modal-actions"><button type="button" class="btn ghost" data-close>Close</button></div>`;
}

/** Open the owner's blocked-address list in the existing modal root. */
export async function openSecurityPanel() {
  const root = document.getElementById('modal-root');
  if (!root) return;
  const close = () => { root.innerHTML = ''; };
  root.innerHTML = `<div class="modal-back" data-back><div class="modal">
    <p class="eyebrow">Owner</p>
    <h2 style="margin-bottom:14px">Security</h2>
    <div class="loading" style="padding:30px 0"><span class="spinner"></span><span>Loading blocked addresses...</span></div>
  </div></div>`;

  root.querySelector('[data-back]').addEventListener('click', (e) => {
    if (e.target.matches('[data-back]')) close();
  });

  let blocked = [];
  let policy = null;
  try {
    const res = await fetch('/api/security/ips', { headers: { accept: 'application/json' } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'The blocked list could not be loaded.');
    blocked = data.blocked || [];
    policy = data.policy || null;
  } catch (err) {
    const modal = root.querySelector('.modal');
    if (modal) modal.innerHTML = `<p class="eyebrow">Owner</p><h2>Security</h2><p class="small" style="color:var(--red);margin-top:12px">${esc(err.message)}</p>
      <div class="modal-actions"><button type="button" class="btn ghost" data-close>Close</button></div>`;
    root.querySelector('[data-close]')?.addEventListener('click', close);
    return;
  }

  const modal = root.querySelector('.modal');
  modal.innerHTML = panel(blocked, policy);
  modal.querySelector('[data-close]')?.addEventListener('click', close);

  const paint = (items) => {
    modal.querySelector('[data-security-list]').innerHTML = list(items);
    const count = modal.querySelector('[data-security-count]');
    if (count) count.textContent = `${items.length} blocked`;
  };

  modal.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-release]');
    if (!button) return;
    const card = button.closest('[data-blocked]');
    const ip = card.dataset.blocked;
    const label = button.textContent;
    button.disabled = true;
    button.textContent = 'Releasing...';
    try {
      const res = await fetch('/api/security/ips', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ip, action: 'unblock' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'That address could not be released.');
      paint(data.blocked || []);
    } catch (err) {
      button.disabled = false;
      button.textContent = label;
      const note = document.createElement('p');
      note.className = 'subscribe-status err';
      note.textContent = err.message;
      card.appendChild(note);
    }
  });
}
