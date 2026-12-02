/* The retention loop's front door: one email a day, opt-in from the calendar. */
import { dayZone } from '../lib/timezone.js';

export function subscribeCard() {
  return `
  <div class="card subscribe" id="subscribe">
    <div class="subscribe-copy">
      <p class="eyebrow">Daily transmission</p>
      <h3>The colour, before you open anything else</h3>
      <p class="small muted">One email at 06:00 your time: today\'s colour, its score, and the single strongest reason behind it. No forecast theatre, no upsell.</p>
    </div>
    <form class="subscribe-form" id="subscribe-form" novalidate>
      <div class="subscribe-input">
        <input type="email" name="email" id="subscribe-email" autocomplete="email" placeholder="you@domain.com" required aria-label="Email address" />
        <button class="btn primary" type="submit">Send it daily</button>
      </div>
      <p class="subscribe-status" id="subscribe-status" role="status" aria-live="polite"></p>
      <p class="tiny muted">One click to leave, any time. Your chart stays in this browser.</p>
    </form>
  </div>`;
}

/* The card used to promise a daily email on a deployment with no mailer behind
   it. Ask the API once whether it can send, and drop the card if it cannot, so
   the page never offers something that would only fail. */
let probe;
function health() {
  if (!probe) {
    try {
      probe = fetch('/api/health', { headers: { accept: 'application/json' } })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null);
    } catch {
      probe = Promise.resolve(null);
    }
  }
  return probe;
}

export function gateSubscribe(card) {
  health().then((state) => {
    if (!card.isConnected) return;
    if (!state || state.ok !== true || state.mail !== 'resend') card.remove();
  });
}

export function wireSubscribe(form, getProfile) {
  const status = form.querySelector('#subscribe-status');
  const input = form.querySelector('input[name="email"]');
  const button = form.querySelector('button[type="submit"]');
  let settled = false;

  const say = (text, kind = '') => {
    status.textContent = text;
    status.className = `subscribe-status ${kind}`;
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (settled) return;

    const email = input.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      say('That address does not look right.', 'err');
      input.focus();
      return;
    }

    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    say('Sending...');
    try {
      /* The chart keeps its birth timezone; the delivery hour follows the
         device, so a reader in London is not woken at Lagos dawn. */
      const profile = getProfile();
      const res = await fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, profile: { ...profile, dayTimezone: dayZone(profile).tz } }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        say(data.error || 'Something went wrong - try again.', 'err');
        button.disabled = false;
        button.removeAttribute('aria-busy');
        return;
      }
      settled = true;
      button.removeAttribute('aria-busy');
      form.classList.add('is-done');
      say(
        data.status === 'already'
          ? 'You are already on the list - it arrives every morning.'
          : 'Check your inbox to confirm. The first one lands tomorrow at 06:00 your time.',
        'ok',
      );
      input.value = '';
    } catch {
      say('Could not reach the mailing service - try again.', 'err');
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  });
}
