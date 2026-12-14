/** Small accessibility helpers shared by the app. */

export function prefersReducedMotion() {
  return !!(typeof window !== 'undefined' && window.matchMedia
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

let liveRegion = null;
function ensureLiveRegion() {
  if (liveRegion && document.body.contains(liveRegion)) return liveRegion;
  liveRegion = document.createElement('div');
  liveRegion.id = 'a11y-live-region';
  liveRegion.setAttribute('role', 'status');
  liveRegion.setAttribute('aria-live', 'polite');
  liveRegion.setAttribute('aria-atomic', 'true');
  liveRegion.className = 'sr-only';
  document.body.appendChild(liveRegion);
  return liveRegion;
}

export function announce(message, politeness = 'polite') {
  const region = ensureLiveRegion();
  region.setAttribute('aria-live', politeness);
  // Reset then set so screen readers re-announce identical messages.
  region.textContent = '';
  requestAnimationFrame(() => { region.textContent = String(message ?? ''); });
  return region;
}

export function focusMain() {
  const main = document.getElementById('main-content');
  if (main) {
    if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
    main.focus({ preventScroll: true });
  }
  return main;
}

export function trapFocus(container) {
  if (!container) return () => {};
  const focusable = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
  const handler = (e) => {
    if (e.key !== 'Tab') return;
    const list = Array.from(container.querySelectorAll(focusable));
    if (!list.length) return;
    const first = list[0];
    const last = list[list.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  container.addEventListener('keydown', handler);
  return () => container.removeEventListener('keydown', handler);
}

export default { prefersReducedMotion, announce, focusMain, trapFocus };
