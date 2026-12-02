/**
 * What can be bought, and for how much.
 *
 * The Worker and the browser both import this, so a price shown on the paywall
 * is the price Paystack is asked to charge. Amounts are in kobo (NGN minor
 * units). A deployment can override one or all of them with PRICE_<FEATURE>
 * environment variables, still in kobo.
 */

export const CURRENCY = 'NGN';

/** One-time unlocks, ordered cheapest first. */
export const FEATURES = {
  risk: {
    key: 'risk',
    label: 'Risk calendar',
    amount: 600000,
    takes: 'A month of days and hours ranked for investment, lottery, casino and sports bets, judged at your own place.',
  },
  analysis: {
    key: 'analysis',
    label: 'Detailed analysis',
    amount: 650000,
    takes: 'Dominance, all 15 placements in ten dimensions, the 12 houses and the full dignity table.',
  },
  vocation: {
    key: 'vocation',
    label: 'Money and work',
    amount: 700000,
    takes: 'Financial astrology, career intelligence and business timing, with dated windows.',
  },
  election: {
    key: 'election',
    label: 'Best dates',
    amount: 800000,
    takes: 'Electional search across a date range, with the recommended window and its reasoning.',
  },
};

export const FEATURE_KEYS = Object.keys(FEATURES);

/** A price in kobo, after any deployment override. */
export function amountFor(feature, env = {}) {
  const base = FEATURES[feature];
  if (!base) return null;
  const override = Number(env[`PRICE_${feature.toUpperCase()}`]);
  return Number.isFinite(override) && override > 0 ? Math.round(override) : base.amount;
}

/** NGN minor units as a display string: 650000 -> "NGN 6,500". */
export function formatPrice(minor) {
  const value = Number(minor) / 100;
  const text = Number.isInteger(value) ? String(value) : value.toFixed(2);
  const [whole, fraction] = text.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `NGN ${grouped}${fraction ? `.${fraction}` : ''}`;
}
