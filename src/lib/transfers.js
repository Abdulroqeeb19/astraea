/**
 * Direct bank transfers, in the browser.
 *
 * Two halves: the paywall offers the account to transfer to and files the
 * buyer's claim, and the owner gets a small queue to approve those claims.
 * Neither half can grant a feature - the Worker writes the unlock only after
 * the owner approves.
 */
import { FEATURES, formatPrice } from './pricing.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const day = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
};

/** The transfer option under the Paystack button, when the deployment has an account. */
export function bankPaySection({ feature, priceLabel, bank, claim }) {
  if (!bank) return '';
  const f = FEATURES[feature];

  const waiting = claim
    ? `<div class="bank-waiting">
        <p class="small">You reported a transfer for this chart on ${esc(day(claim.createdAt) || 'a recent day')}.</p>
        <p class="tiny muted">It is waiting for confirmation. This view opens as soon as it is confirmed - no need to send again.</p>
      </div>`
    : '';

  const form = claim ? '' : `
    <form data-bank-form novalidate>
      <div class="field">
        <label for="bank-payer">Name on the transfer</label>
        <input id="bank-payer" name="payerName" autocomplete="name" maxlength="80" required />
      </div>
      <div class="field">
        <label for="bank-ref">Transfer reference from your receipt</label>
        <input id="bank-ref" name="transferRef" maxlength="64" placeholder="e.g. 1234567890" required />
        <span class="hint">The session ID, reference or narration your bank shows for the payment.</span>
      </div>
      <div class="field">
        <label for="bank-note">Anything else (optional)</label>
        <textarea id="bank-note" name="note" rows="2" maxlength="400"></textarea>
      </div>
      <button class="btn primary" type="submit">I have sent the transfer</button>
      <p class="subscribe-status" data-bank-status role="status" aria-live="polite"></p>
    </form>`;

  return `
    <details class="bank-pay" data-bank-feature="${esc(feature)}">
      <summary>Pay by direct bank transfer</summary>
      <div class="bank-body">
        <p class="small muted">Send ${esc(priceLabel)} to this account, then record the transfer here. ${f ? esc(f.takes) : ''}</p>
        <dl class="bank-dl">
          <div><dt>Bank</dt><dd>${esc(bank.bank)}</dd></div>
          <div><dt>Account name</dt><dd>${esc(bank.name)}</dd></div>
          <div><dt>Account number</dt><dd class="mono">${esc(bank.number)}</dd></div>
          <div><dt>Amount</dt><dd class="mono">${esc(priceLabel)}</dd></div>
        </dl>
        <div class="bank-copy">
          <button type="button" class="btn ghost sm" data-bank-copy="${esc(bank.number)}">Copy account number</button>
          <span class="tiny muted" data-bank-copy-status role="status" aria-live="polite"></span>
        </div>
        ${bank.note ? `<p class="tiny muted">${esc(bank.note)}</p>` : ''}
        ${waiting}
        ${form}
        <p class="tiny muted">A transfer is confirmed by hand, so it is not instant. Card and USSD payments, through Paystack, unlock immediately.</p>
      </div>
    </details>`;
}

export function wireBankPay(root, { feature, chartKey, onFiled }) {
  const form = root.querySelector('[data-bank-form]');
  const copy = root.querySelector('[data-bank-copy]');
  if (copy) {
    copy.addEventListener('click', async () => {
      const status = root.querySelector('[data-bank-copy-status]');
      try {
        await navigator.clipboard.writeText(copy.dataset.bankCopy);
        if (status) status.textContent = 'Copied';
      } catch {
        if (status) status.textContent = copy.dataset.bankCopy;
      }
    });
  }
  if (!form) return;

  const btn = form.querySelector('button[type="submit"]');
  const status = form.querySelector('[data-bank-status]');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const label = btn.textContent;
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    btn.textContent = 'Recording...';
    if (status) { status.textContent = ''; status.className = 'subscribe-status'; }
    try {
      const res = await fetch('/api/transfers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          feature,
          chartKey,
          payerName: form.elements.payerName.value,
          transferRef: form.elements.transferRef.value,
          note: form.elements.note.value,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'The transfer could not be recorded.');
      if (status) { status.textContent = 'Recorded. It will be confirmed shortly.'; status.className = 'subscribe-status ok'; }
      if (onFiled) setTimeout(onFiled, 700);
    } catch (err) {
      if (status) { status.textContent = err.message; status.className = 'subscribe-status err'; }
      btn.disabled = false;
      btn.removeAttribute('aria-busy');
      btn.textContent = label;
    }
  });
}

/* ------------------------------------------------------------------ */
/* owner's queue                                                       */
/* ------------------------------------------------------------------ */
function claimRow(row) {
  const f = FEATURES[row.feature];
  const amount = formatPrice(row.amount);
  return `
    <div class="claim" data-claim="${esc(row.id)}">
      <div class="claim-top">
        <span class="claim-name">${esc(row.payerName)}</span>
        <span class="chip gold">${esc(f ? f.label : row.feature)}</span>
        <span class="claim-amount mono">${esc(amount)}</span>
      </div>
      <div class="claim-meta">
        <span>Ref <b class="mono">${esc(row.transferRef)}</b></span>
        <span>${esc(day(row.createdAt))}</span>
      </div>
      <code class="acct-id">${esc(row.chartKey)}</code>
      ${row.note ? `<p class="claim-note">${esc(row.note)}</p>` : ''}
      <div class="claim-actions">
        <button type="button" class="btn primary sm" data-claim-approve>Approve and unlock</button>
        <button type="button" class="btn ghost sm" data-claim-decline>Decline</button>
      </div>
    </div>`;
}

function panel(bank, pending) {
  const list = pending.length
    ? pending.map(claimRow).join('')
    : '<p class="small muted">Nothing is waiting. A buyer\'s transfer shows up here as soon as they record it.</p>';
  return `
    <p class="eyebrow">Owner</p>
    <h2 style="margin-bottom:6px">Bank transfers</h2>
    <p class="small muted" style="margin-bottom:18px">Check each reference against your bank statement, then approve it. Approval writes the same unlock a card payment writes.</p>
    ${bank
      ? `<p class="tiny muted" style="margin-bottom:14px">Receiving account: ${esc(bank.bank)} | ${esc(bank.name)} | ${esc(bank.number)}</p>`
      : '<p class="tiny muted" style="margin-bottom:14px">No receiving account is set. Add BANK_NAME, BANK_ACCOUNT_NAME and BANK_ACCOUNT_NUMBER to this deployment to offer transfers.</p>'}
    <div class="claim-list" data-claim-list>${list}</div>
    <div class="modal-actions"><button type="button" class="btn ghost" data-close>Close</button></div>`;
}

/** Open the owner's pending-transfer queue in the existing modal root. */
export async function openTransferQueue() {
  const root = document.getElementById('modal-root');
  if (!root) return;
  const close = () => { root.innerHTML = ''; };
  root.innerHTML = `<div class="modal-back" data-back><div class="modal">
    <p class="eyebrow">Owner</p>
    <h2 style="margin-bottom:14px">Bank transfers</h2>
    <div class="loading" style="padding:30px 0"><span class="spinner"></span><span>Loading claims...</span></div>
  </div></div>`;

  root.querySelector('[data-back]').addEventListener('click', (e) => {
    if (e.target.matches('[data-back]')) close();
  });

  let pending = [];
  let bank = null;
  try {
    const res = await fetch('/api/transfers/queue', { headers: { accept: 'application/json' } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'The queue could not be loaded.');
    pending = data.pending || [];
    bank = data.bank || null;
  } catch (err) {
    const modal = root.querySelector('.modal');
    if (modal) modal.innerHTML = `<p class="eyebrow">Owner</p><h2>Bank transfers</h2><p class="small" style="color:var(--red);margin-top:12px">${esc(err.message)}</p>
      <div class="modal-actions"><button type="button" class="btn ghost" data-close>Close</button></div>`;
    root.querySelector('[data-close]')?.addEventListener('click', close);
    return;
  }

  const modal = root.querySelector('.modal');
  modal.innerHTML = panel(bank, pending);
  modal.querySelector('[data-close]')?.addEventListener('click', close);

  modal.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-claim-approve], [data-claim-decline]');
    if (!button) return;
    const card = button.closest('[data-claim]');
    const id = card.dataset.claim;
    const approve = button.hasAttribute('data-claim-approve');
    const label = button.textContent;
    card.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    button.textContent = approve ? 'Approving...' : 'Declining...';
    try {
      const res = await fetch('/api/transfers/decide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, decision: approve ? 'approve' : 'decline' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'That decision did not go through.');
      const list = modal.querySelector('[data-claim-list]');
      list.innerHTML = (data.pending || []).length
        ? data.pending.map(claimRow).join('')
        : '<p class="small muted">Nothing is waiting. A buyer\'s transfer shows up here as soon as they record it.</p>';
    } catch (err) {
      card.querySelectorAll('button').forEach((b) => { b.disabled = false; });
      button.textContent = label;
      const note = document.createElement('p');
      note.className = 'state state-error';
      note.setAttribute('role', 'alert');
      note.textContent = err.message;
      card.appendChild(note);
    }
  });
}
