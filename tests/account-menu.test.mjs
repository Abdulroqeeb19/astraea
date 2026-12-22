/**
 * The header account menu has to shut from anywhere on the page, not only from
 * its own two owner buttons. A person who opens it and changes their mind
 * presses Escape or clicks the page behind it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, waitFor, sleep, click } from './helpers/app.mjs';

const PROFILE = {
  name: 'Alex Rivera',
  date: '1990-06-15',
  time: '14:32',
  offset: -4,
  lat: 40.7128,
  lon: -74.006,
  place: 'New York, NY',
  timezone: 'America/New_York',
  houseSystem: 'placidus',
  timeUnknown: false,
  sample: true,
};

const menu = () => document.querySelector('details.acct');
const isOpen = () => !!menu()?.hasAttribute('open');
const open = () => menu().setAttribute('open', '');
const press = (target, type = 'pointerdown') => target.dispatchEvent(
  new window.MouseEvent(type, { bubbles: true, cancelable: true }),
);
const escape = () => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

test('the account menu closes on an outside click and on Escape', async () => {
  await bootApp({ profile: PROFILE });
  await waitFor(() => menu(), { label: 'the account menu in the header' });
  /* A late render would replace the header, so let the first paint settle. */
  await sleep(100);
  assert.equal(document.querySelector('.acct-menu .acct-settings')?.getAttribute('href'), '/settings');

  open();
  assert.equal(isOpen(), true);
  press(menu().querySelector('.acct-menu'), 'click');
  assert.equal(isOpen(), true, 'a click inside the menu does not close it');

  press(document.querySelector('main'));
  assert.equal(isOpen(), false, 'a press on the page behind closes it');

  open();
  escape();
  assert.equal(isOpen(), false, 'Escape closes it');
  assert.equal(document.activeElement, menu().querySelector('summary'), 'focus goes back to the control that opened it');

  /* An open dialog owns Escape, so the menu behind it stays as it was. */
  const root = document.getElementById('modal-root');
  root.innerHTML = '<div class="modal"><button type="button">Inside</button></div>';
  open();
  escape();
  assert.equal(isOpen(), true, 'a dialog on top keeps Escape for itself');
  root.innerHTML = '';
});

test('the account menu closes when the view changes', async () => {
  await bootApp({ profile: PROFILE });
  await waitFor(() => menu(), { label: 'the account menu in the header' });
  await sleep(100);
  open();
  assert.equal(isOpen(), true);
  click('[data-view="chart"]');
  await waitFor(() => document.querySelector('.wheel-wrap svg'), { label: 'the Chart view' });
  assert.equal(isOpen(), false, 'the repainted header has a closed menu');
  assert.equal(window.location.pathname, '/chart');
});

test('the menu still closes after the header is repainted', async () => {
  await bootApp({ profile: PROFILE });
  await waitFor(() => menu(), { label: 'the account menu in the header' });
  await sleep(100);

  open();
  press(document.body);
  assert.equal(isOpen(), false);

  /* Signing in and out repaints the header. The listener lives on the document,
     so the new menu answers to Escape too. */
  open();
  escape();
  assert.equal(isOpen(), false);
});
