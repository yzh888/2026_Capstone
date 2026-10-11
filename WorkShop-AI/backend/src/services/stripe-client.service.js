const { getStripeConfig, isStripeConfigured } = require('../config/env');
const { AppError } = require('../utils/app-error');

let cached = null;

/**
 * Returns a Stripe SDK client built from STRIPE_SECRET_KEY.
 * The package is required lazily so the rest of the API (and every test that
 * never touches Stripe) still loads when `stripe` is not installed yet.
 * Tests replace this whole module with jest.mock.
 */
function getStripe() {
  if (!isStripeConfigured()) {
    throw new AppError(503, 'STRIPE_NOT_CONFIGURED', 'Stripe payments are not configured on this server.');
  }
  const { secretKey } = getStripeConfig();
  if (!cached || cached.key !== secretKey) {
    // eslint-disable-next-line global-require
    const Stripe = require('stripe');
    cached = { key: secretKey, client: new Stripe(secretKey, { maxNetworkRetries: 2, timeout: 15_000 }) };
  }
  return cached.client;
}

module.exports = { getStripe };
