/**
 * The floating assistant.
 *
 * It is mounted once, outside the app shell, so a re-render (a new chart, a new
 * tab) never loses the conversation. The panel holds no secrets and no
 * instructions: it sends a question and a few chart facts, and the Worker keeps
 * the key and the guide.
 */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const OPENERS = [
  'What does a green day mean?',
  'Why is today this colour?',
  'What is a house?',
  'How do I export the PDF?',
];

const GREETING = 'Ask me anything about this chart or how Cosmoryth works. I can explain a score, a reading, or where to find something.';

export function mountAssistant(getContext) {
  if (typeof document === 'undefined' || document.getElementById('cosmoryth-assistant')) return;

  const root = document.createElement('div');
  root.id = 'cosmoryth-assistant';
  root.className = 'ai';
  root.innerHTML = `
    <section class="ai-panel" id="ai-panel" hidden aria-label="Cosmoryth assistant">
      <div class="ai-head">
        <div>
          <p class="ai-title">Cosmoryth guide</p>
          <p class="ai-sub">This chart, the calendar, and what a reading means</p>
        </div>
        <button type="button" class="ai-close" data-ai-close aria-label="Close the assistant">Close</button>
      </div>
      <div class="ai-log" data-ai-log role="log" aria-live="polite"></div>
      <div class="ai-chips" data-ai-chips>
        ${OPENERS.map((q) => `<button type="button" class="ai-chip" data-ai-ask="${esc(q)}">${esc(q)}</button>`).join('')}
      </div>
      <form class="ai-form" data-ai-form>
        <input data-ai-input placeholder="Ask about this chart or the site" maxlength="700" autocomplete="off" aria-label="Your question" />
        <button type="submit" class="btn primary sm">Send</button>
      </form>
      <p class="ai-note">A timing tool, not a verdict. The guide explains the site and this chart; it is not medical, legal or financial advice.</p>
    </section>
    <button type="button" class="ai-fab" data-ai-open aria-expanded="false" aria-controls="ai-panel">
      <span class="ai-fab-mark" aria-hidden="true">\u2726</span>
      <span class="ai-fab-text">Ask</span>
    </button>`;
  document.body.appendChild(root);

  const panel = root.querySelector('#ai-panel');
  const log = root.querySelector('[data-ai-log]');
  const fab = root.querySelector('[data-ai-open]');
  const form = root.querySelector('[data-ai-form]');
  const input = root.querySelector('[data-ai-input]');
  const chips = root.querySelector('[data-ai-chips]');
  const sendBtn = form.querySelector('button[type="submit"]');

  const history = [];
  let greeted = false;
  let busy = false;

  function say(role, text, cls = '') {
    const bubble = document.createElement('p');
    bubble.className = `ai-msg ${role}${cls ? ` ${cls}` : ''}`;
    bubble.textContent = text;
    log.appendChild(bubble);
    log.scrollTop = log.scrollHeight;
    return bubble;
  }

  function openPanel() {
    panel.hidden = false;
    root.classList.add('open');
    fab.setAttribute('aria-expanded', 'true');
    if (!greeted) { say('assistant', GREETING); greeted = true; }
    if (window.matchMedia('(min-width: 761px)').matches) input.focus();
  }

  function closePanel() {
    panel.hidden = true;
    root.classList.remove('open');
    fab.setAttribute('aria-expanded', 'false');
    fab.focus();
  }

  async function send(question) {
    const q = String(question || '').trim();
    if (!q || busy) return;
    busy = true;
    sendBtn.disabled = true;
    form.setAttribute('aria-busy', 'true');
    input.value = '';
    chips.hidden = true;
    say('user', q);
    const thinking = say('assistant', 'Thinking...', 'pending');

    try {
      const res = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          history: history.slice(-6),
          context: typeof getContext === 'function' ? getContext() : {},
        }),
      });
      const data = await res.json().catch(() => ({}));
      thinking.remove();
      if (!res.ok) throw new Error(data.error || 'No answer came back.');
      say('assistant', data.reply);
      history.push({ role: 'user', content: q }, { role: 'assistant', content: data.reply });
    } catch (err) {
      thinking.remove();
      say('assistant', err.message, 'bad');
    } finally {
      busy = false;
      sendBtn.disabled = false;
      form.removeAttribute('aria-busy');
      if (!panel.hidden && window.matchMedia('(min-width: 761px)').matches) input.focus();
    }
  }

  fab.addEventListener('click', () => (panel.hidden ? openPanel() : closePanel()));
  root.querySelector('[data-ai-close]').addEventListener('click', closePanel);
  form.addEventListener('submit', (event) => { event.preventDefault(); send(input.value); });
  chips.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-ai-ask]');
    if (chip) send(chip.dataset.aiAsk);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !panel.hidden) closePanel();
  });
}
