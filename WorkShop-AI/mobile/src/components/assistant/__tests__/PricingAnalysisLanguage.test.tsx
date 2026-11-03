import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';

import i18n from '../../../i18n';
import type { PricingResponse } from '../../../types/aiV3';
import { PricingAnalysisView } from '../PricingAnalysisView';

const timestamp = '2026-11-03T23:30:00Z';
const response: PricingResponse = {
  status: 'pricing_analysis', clarification: null, message: 'Saved reference',
  next_action: 'review_price_reference', task_revision: 1,
  pricing: {
    schema_version: 'pricing-insight-public-v1a', outcome: 'ok', statistics: null,
    reasons: [], limitations: [], computed_at: timestamp, expires_at: '2030-01-01T00:00:00Z',
    context: {
      categories: [], geography: null,
      comparison: {
        currency: { code: 'TRY', fraction_digits: 2 },
        basis: { price_kind: 'fixed', quantity: '1', unit: 'job' },
        scope: { label: 'Tap repair', inclusions: { labor: 'included' } },
      },
    },
    data_source: {}, accounting: { independent_provider_count: 3000 },
    freshness: { oldest_price_verified_at: timestamp, newest_price_verified_at: null }, method: {},
  },
  metadata: {
    schema_version: 'ai-v3-pricing-response-v1a', prompt_version: 'test',
    location_authority: { status: 'active', revision: 1 }, validated_at: timestamp,
  },
  provider_price: {
    status: 'available', service_id: 'service-1', provider_id: 'provider-1',
    amount_minor: '900719925474099301', currency: { code: 'TRY', fraction_digits: 2, registry_version: 'test' },
    source_class: 'provider_declared', confirmed_at: timestamp, claim: 'current_provider_listing_not_paid_job_price',
  },
  analytics: {
    schema_version: 'pricing-observed-analytics-v1', population: 'synthetic_fixture', policy_version: null,
    history: { status: 'observed_changes', periods: [{ start: timestamp, end: timestamp, provider_count: 3000, sample_count: 3000, median_minor: '150005', median_exact: { numerator: '150005', denominator: '1' } }], change: null, claim: 'Observed listings' },
    time: { status: 'observed', timezone: 'UTC', dynamic_surcharges: 'unsupported', message: '' },
    demand: { status: 'observed', definition: 'Submitted requests', timezone: 'UTC', buckets: [{ start: timestamp, end: timestamp, count: 3000 }] },
    forecast: { status: 'forecast', method: 'baseline', start: timestamp, predicted_count: 3100.25 },
  },
  scope_choice: { status: 'required', question: 'Choose a package', options: [{ id: 'basic', label: 'Basic package' }] },
};

beforeEach(async () => {
  await i18n.changeLanguage('en');
});

afterEach(async () => {
  await i18n.changeLanguage('en');
});

it('updates exact prices, dates and labels without selecting a package again', async () => {
  const onPackage = jest.fn();
  await render(<I18nextProvider i18n={i18n}><PricingAnalysisView response={response} active disabled={false} historical={false} onPackage={onPackage} /></I18nextProvider>);

  expect(screen.getByText(/9,007,199,254,740,993\.01/)).toBeTruthy();
  expect(screen.getByText(/Computed.*3 Nov 2026.*11:30 pm/)).toBeTruthy();
  expect(screen.getByText(/3,000 provider profiles/)).toBeTruthy();
  expect(screen.getByText(/3,100.25 submitted requests/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Basic package'));
  expect(onPackage).toHaveBeenCalledTimes(1);

  await act(async () => { await i18n.changeLanguage('tr'); });

  expect(screen.getByText(/₺9\.007\.199\.254\.740\.993,01/)).toBeTruthy();
  expect(screen.getByText('3.000')).toBeTruthy();
  expect(screen.getByText(/3\.000 sağlayıcı profili/)).toBeTruthy();
  expect(screen.getByText(/3\.000 talep/)).toBeTruthy();
  expect(screen.getByText(/3\.100,25 gönderilmiş talep/)).toBeTruthy();
  expect(screen.getByText(/Hesaplama zamanı.*3 Kas 2026.*23:30/)).toBeTruthy();
  expect(screen.getByText(/Sağlayıcı onay tarihleri:.*Kullanılamıyor/)).toBeTruthy();
  expect(screen.getByText('Karşılaştırılabilir iş paketini seçin')).toBeTruthy();
  expect(onPackage).toHaveBeenCalledTimes(1);
  expect(onPackage).toHaveBeenCalledWith('basic');
  expect(response.provider_price?.status === 'available' && response.provider_price.amount_minor).toBe('900719925474099301');
});

it.each([
  { code: 'JPY', digits: 0, amount: '1234', expected: /1\.234/ },
  { code: 'KWD', digits: 3, amount: '1234', expected: /1,234/ },
  { code: 'USD', digits: 3, amount: '1234', expected: /1,234/ },
])('keeps the supplied minor-unit scale for $code ($digits digits)', async ({ code, digits, amount, expected }) => {
  await i18n.changeLanguage('tr');
  const value = structuredClone(response);
  const context = value.pricing.context as { comparison: { currency: { code: string; fraction_digits: number } } };
  context.comparison.currency = { code, fraction_digits: digits };
  if (value.provider_price?.status === 'available') value.provider_price.amount_minor = amount;
  await render(<I18nextProvider i18n={i18n}><PricingAnalysisView response={value} active={false} disabled historical /></I18nextProvider>);
  expect(screen.getByText(new RegExp('^Seçilen sağlayıcının ilan fiyatı:.*' + expected.source))).toBeTruthy();
});
