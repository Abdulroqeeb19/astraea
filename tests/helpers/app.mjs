/**
 * Boots the real app in jsdom for the integration tests.
 *
 * main.js owns its state at module scope and starts booting as soon as it is
 * imported, so every boot gets a fresh DOM, a fresh localStorage and a fresh
 * module instance (cache-busting query). Nothing is mocked except the place
 * geocoder, which is a network call.
 */
import { JSDOM } from 'jsdom';

const MAIN_URL = new URL('../../src/main.js', import.meta.url).href;
export const PROFILE_KEY = 'astraea.profile.v2';
let boots = 0;

/** Unhandled rejections raised by the app while a test runs. */
export const errors = [];
process.on('unhandledRejection', (err) => errors.push(err));

/* The geocoder answer for "Paris" - the same shape Open-Meteo returns. */
export const PARIS = {
  name: 'Paris',
  latitude: 48.8566,
  longitude: 2.3522,
  timezone: 'Europe/Paris',
  admin1: 'Ile-de-France',
  country: 'France',
};

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function waitFor(check, { timeout = 20000, label = 'condition' } = {}) {
  const started = Date.now();
  for (;;) {
    const value = check();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error(`timed out after ${timeout}ms waiting for ${label}`);
    await sleep(25);
  }
}

export function stubPlaces(results = [PARIS]) {
  global.fetch = async (url) => {
    const target = String(url);
    if (target.includes('geocoding-api.open-meteo.com')) {
      return { ok: true, status: 200, json: async () => ({ results }) };
    }
    /* The app asks who is signed in and what they own on every boot. Tests
       run as the owner so the gated views render their real engines. */
    if (target.includes('/api/entitlements')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          signedIn: true,
          user: { sub: 'test-owner', name: 'Test Owner', email: '' },
          owner: true,
          unlocks: [],
          prices: {},
          payments: 'paystack',
        }),
      };
    }
    throw new Error(`unexpected network call in a test: ${url}`);
  };
}

export function resetDom(url = 'http://localhost/') {
  const dom = new JSDOM(
    '<!doctype html><html><body><div id="app"></div><div id="modal-root"></div></body></html>',
    { url, pretendToBeVisual: true },
  );
  const w = dom.window;
  global.window = w;
  global.document = w.document;
  global.localStorage = w.localStorage;
  global.FormData = w.FormData;
  global.HTMLElement = w.HTMLElement;
  global.Node = w.Node;
  global.Event = w.Event;
  global.MouseEvent = w.MouseEvent;
  global.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
  w.scrollTo = () => {};
  if (!w.matchMedia) {
    w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  }
  return dom;
}

/** Boot the app, optionally from a profile already in localStorage and a URL. */
export async function bootApp({ profile, url } = {}) {
  resetDom(url);
  stubPlaces();
  if (profile) localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  boots += 1;
  await import(`${MAIN_URL}?boot=${boots}`);
  await waitFor(() => {
    const main = document.querySelector('main');
    return main && !main.querySelector('.loading') && main.textContent.trim().length > 200;
  }, { label: 'the app to finish booting' });
}

export function click(elOrSelector) {
  const el = typeof elOrSelector === 'string' ? document.querySelector(elOrSelector) : elOrSelector;
  if (!el) throw new Error(`nothing to click for ${elOrSelector}`);
  el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
  return el;
}

export function setField(selector, value) {
  const el = document.querySelector(selector);
  if (!el) throw new Error(`missing field ${selector}`);
  el.value = value;
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
  return el;
}

export function submitForm(selector = '#birth-form') {
  const form = document.querySelector(selector);
  if (!form) throw new Error(`missing form ${selector}`);
  form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  return form;
}

export const savedProfile = () => JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null');

export const text = (selector) => (document.querySelector(selector)?.textContent || '').replace(/\s+/g, ' ').trim();
