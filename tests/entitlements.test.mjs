/**
 * The money rules: what a feature costs, who counts as the owner, and whether
 * a webhook signature is really Paystack's.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { FEATURE_KEYS, amountFor, formatPrice } from '../src/lib/pricing.js';
import { isOwner } from '../worker/entitlements.js';
import { paystackSignature, validWebhook } from '../worker/paystack.js';
import { bankDetails, cleanPayerName, cleanTransferRef } from '../worker/transfers.js';
import { claimEmail } from '../worker/templates.js';
import { chartKey, validChartKey } from '../src/lib/chart-key.js';

const PROFILE = { date: '1990-06-15', time: '14:32', lat: 40.7128, lon: -74.006, houseSystem: 'placidus' };

test('a chart key is stable, and every chart change makes a new one', () => {
  const key = chartKey(PROFILE);
  assert.equal(key, chartKey({ ...PROFILE }));
  assert.notEqual(key, chartKey({ ...PROFILE, time: '14:33' }));
  assert.notEqual(key, chartKey({ ...PROFILE, lat: 40.72 }));
  assert.notEqual(key, chartKey({ ...PROFILE, houseSystem: 'whole' }));
  assert.equal(validChartKey(key), true);
  assert.equal(validChartKey('short'), false);
  assert.equal(validChartKey('has spaces and slashes/'), false);
});

test('every paid feature has a positive price, and an override still counts', () => {
  assert.deepEqual(FEATURE_KEYS.sort(), ['analysis', 'election', 'vocation']);
  for (const key of FEATURE_KEYS) {
    assert.ok(amountFor(key) > 0, `${key} has a price`);
  }
  assert.equal(amountFor('analysis', { PRICE_ANALYSIS: '123400' }), 123400);
  assert.equal(amountFor('analysis', { PRICE_ANALYSIS: '-1' }), amountFor('analysis'));
  assert.equal(amountFor('nope'), null);
});

test('prices render as whole naira', () => {
  assert.equal(formatPrice(650000), 'NGN 6,500');
  assert.equal(formatPrice(800000), 'NGN 8,000');
});

test('the owner is matched by exact sub, never by prefix or email', () => {
  const env = { OWNER_SUBS: 'abc123, def456' };
  assert.equal(isOwner(env, { sub: 'abc123' }), true);
  assert.equal(isOwner(env, { sub: 'def456' }), true);
  assert.equal(isOwner(env, { sub: 'abc' }), false);
  assert.equal(isOwner(env, { sub: 'abc1234' }), false);
  assert.equal(isOwner(env, { email: 'abc123' }), false);
  assert.equal(isOwner({}, { sub: 'abc123' }), false);
  assert.equal(isOwner(env, null), false);
});

test('the owner can also be named by the email their sign-in proved', () => {
  const env = { OWNER_EMAILS: ' Owner@Astraea.test , second@astraea.test' };
  assert.equal(isOwner(env, { sub: 'u1', email: 'owner@astraea.test' }), true);
  assert.equal(isOwner(env, { sub: 'u1', email: 'OWNER@ASTRAEA.TEST' }), true);
  assert.equal(isOwner(env, { sub: 'u1', email: 'owner@astraea.test', email_verified: true }), true);
  assert.equal(isOwner(env, { sub: 'u1', email: 'owner@astraea.test', email_verified: false }), false);
  assert.equal(isOwner(env, { sub: 'u1', email: 'someone@astraea.test' }), false);
  assert.equal(isOwner(env, { sub: 'u1' }), false);
  assert.equal(isOwner(env, { email: 'owner@astraea.test' }), false, 'an address without a signed-in account is not an owner');
  assert.equal(isOwner({ OWNER_EMAILS: '' }, { sub: 'u1', email: 'owner@astraea.test' }), false);
});

test('a transfer reference is short, printable and has no spaces', () => {
  assert.equal(cleanTransferRef('TRX-9001'), 'TRX-9001');
  assert.equal(cleanTransferRef(' 1234567890 '), '1234567890');
  assert.equal(cleanTransferRef('AB12'), 'AB12');
  assert.equal(cleanTransferRef('has space'), null);
  assert.equal(cleanTransferRef('abc'), null);
  assert.equal(cleanTransferRef(''), null);
  assert.equal(cleanTransferRef('-leading'), null);
  assert.equal(cleanTransferRef('x'.repeat(65)), null);
});

test('the payer name is trimmed, but a one-letter name is not a payer', () => {
  assert.equal(cleanPayerName('  Ada   Obi '), 'Ada Obi');
  assert.equal(cleanPayerName('A'), null);
  assert.equal(cleanPayerName('x'.repeat(81)), null);
  assert.equal(cleanPayerName(null), null);
});

test('bank details are only offered when bank, name and a real number are set', () => {
  assert.equal(bankDetails({}), null);
  assert.equal(bankDetails({ BANK_NAME: 'GTBank' }), null);
  assert.equal(bankDetails({ BANK_NAME: 'GTBank', BANK_ACCOUNT_NAME: 'Astraea', BANK_ACCOUNT_NUMBER: '123' }), null);
  const details = bankDetails({
    BANK_NAME: ' GTBank ', BANK_ACCOUNT_NAME: ' Astraea Ltd ',
    BANK_ACCOUNT_NUMBER: '0123-456-789', BANK_TRANSFER_NOTE: 'Use your name as narration',
  });
  assert.deepEqual(details, {
    bank: 'GTBank', name: 'Astraea Ltd', number: '0123456789',
    note: 'Use your name as narration',
  });
});

test('the owner alert names the payer, the amount and the reference', () => {
  const mail = claimEmail({
    payerName: 'Ada Obi', featureLabel: 'Detailed analysis', amountLabel: 'NGN 6,500',
    transferRef: 'TRX-9001', chartKey: '1990-06-15|14:32|40.713|-74.006|placidus',
    note: 'Paid from GTB', createdAt: '2026-11-29T07:00:00.000Z', appUrl: 'https://astraea.test',
  });
  assert.match(mail.subject, /NGN 6,500 from Ada Obi/);
  assert.match(mail.text, /Reference: TRX-9001/);
  assert.match(mail.text, /Paid from GTB/);
  assert.match(mail.text, /astraea\.test/);
  assert.match(mail.html, /TRX-9001/);
  assert.doesNotMatch(mail.html, /Unsubscribe/, 'an owner alert is not the daily digest');
});

test('a webhook signature is only accepted when it is HMAC-SHA512 of the body', async () => {
  const secret = 'sk_test_example';
  const body = JSON.stringify({ event: 'charge.success', data: { reference: 'r1' } });
  const good = await paystackSignature(body, secret);
  assert.equal(good.length, 128);
  assert.equal(await validWebhook(body, good, secret), true);
  assert.equal(await validWebhook(body, good, 'other-secret'), false);
  assert.equal(await validWebhook(`${body} `, good, secret), false);
  assert.equal(await validWebhook(body, '', secret), false);
});
