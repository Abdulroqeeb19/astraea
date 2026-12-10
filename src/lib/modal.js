/**
 * The one place that opens a dialog.
 *
 * Every dialog in the app is written into #modal-root, so each caller used to
 * own the same three jobs and they drifted: no role, no aria-modal, and focus
 * stayed on the page behind the dialog. This module owns them once, for the
 * birth form, the account notice, the owner's transfer queue and the owner's
 * security panel. It also keeps the keyboard inside the dialog, closes on
 * Escape, and puts focus back where it was.
 */

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

let dialogEl = null;
let previousFocus = null;
let currentLabel = '';
let keyHandler = null;
let seq = 0;

const host = () => document.getElementById('modal-root');

/** role, aria-modal, a name from the heading, and a tab stop for the dialog. */
function decorate(dialog, label) {
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('tabindex', '-1');
  const heading = dialog.querySelector('h1,h2,h3');
  if (heading) {
    if (!heading.id) heading.id = `modal-title-${(seq += 1)}`;
    dialog.setAttribute('aria-labelledby', heading.id);
    dialog.removeAttribute('aria-label');
  } else if (label) {
    dialog.setAttribute('aria-label', label);
    dialog.removeAttribute('aria-labelledby');
  } else {
    dialog.removeAttribute('aria-labelledby');
  }
}

function focusFirst(dialog) {
  const first = dialog.querySelector(FOCUSABLE);
  (first || dialog).focus();
}

/** Escape closes; Tab and Shift+Tab stay inside the dialog. */
function onKey(e) {
  if (!dialogEl) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    closeModal();
    return;
  }
  if (e.key !== 'Tab') return;
  const list = Array.from(dialogEl.querySelectorAll(FOCUSABLE));
  if (!list.length) {
    e.preventDefault();
    dialogEl.focus();
    return;
  }
  const first = list[0];
  const last = list[list.length - 1];
  if (!dialogEl.contains(document.activeElement)) {
    e.preventDefault();
    first.focus();
    return;
  }
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
    return;
  }
  if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

/** Open `html` in the shared root and take the keyboard into the dialog. */
export function openModal(html, { label = '' } = {}) {
  const root = host();
  if (!root) return null;
  root.innerHTML = html;
  dialogEl = root.querySelector('.modal');
  currentLabel = label;
  if (!dialogEl) return null;
  decorate(dialogEl, label);
  /* The backdrop is a close target in every caller, so mark it once here and
     let the app's existing delegated click handler do the rest. */
  const back = root.querySelector('.modal-back');
  if (back) back.setAttribute('data-close-modal', '');
  /* Only a real control is worth returning to. The account notice opens after
     the page has re-rendered, so the browser's active element is already the
     body, which cannot take focus back. */
  const opener = document.activeElement;
  previousFocus = opener instanceof Element
    && opener !== document.body
    && opener !== document.documentElement ? opener : null;
  if (!keyHandler) {
    keyHandler = onKey;
    document.addEventListener('keydown', keyHandler, true);
  }
  focusFirst(dialogEl);
  return dialogEl;
}

/** Replace what is inside the open dialog, and keep its role and focus. */
export function setModalContent(html) {
  if (!dialogEl) return openModal(html, { label: currentLabel });
  dialogEl.innerHTML = html;
  decorate(dialogEl, currentLabel);
  focusFirst(dialogEl);
  return dialogEl;
}

/** Close the dialog, drop the keyboard hook and give focus back. */
export function closeModal() {
  const root = host();
  if (root) root.innerHTML = '';
  dialogEl = null;
  if (keyHandler) {
    document.removeEventListener('keydown', keyHandler, true);
    keyHandler = null;
  }
  const back = previousFocus;
  previousFocus = null;
  if (back && back.isConnected) {
    back.focus();
    return;
  }
  /* The control that opened the dialog can be gone: the account notice is
     opened by a Delete button that the re-render removes. Landing on the page
     body loses the keyboard position, so the page itself takes focus. */
  const page = document.querySelector('main');
  if (!page) return;
  if (!page.hasAttribute('tabindex')) page.setAttribute('tabindex', '-1');
  page.focus({ preventScroll: true });
}
