import { fireEvent, render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';
import { router } from 'expo-router';

import i18n from '../../../i18n';
import type { AiRecommendation, PublicResponse } from '../../../types/aiV3';
import { AiReply } from '../AiReply';

jest.mock('@expo/vector-icons/MaterialIcons', () => () => null);
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const providerId = '11111111-1111-4111-8111-111111111111';
const serviceId = '22222222-2222-4222-8222-222222222222';
const evidenceId = '33333333-3333-4333-8333-333333333333';
const conversationId = '77777777-7777-4777-8777-777777777777';

const recommendation: AiRecommendation = {
  provider_id: providerId,
  service_id: serviceId,
  rank: 1,
  business_name: 'Clear View Cleaning',
  experience_years: 8,
  verification_status: 'verified',
  rating: { average: 4.8, count: 20, label: 'Aggregate listing rating' },
  service: {
    title: 'Window cleaning',
    category: { id: '44444444-4444-4444-8444-444444444444', name: 'Cleaning', slug: 'cleaning' },
    reference_price: { minor: '15000', currency: 'AUD', semantics: 'reference' },
  },
  coverage: { city: 'Sydney', district: 'Chippendale', country_code: 'AU', distance_km: 2.3, radius_km: 15, coverage: true, distance_basis: 'service_area_centre', location_precision: 'area_centre' },
  availability: null,
  rationales: [{ need_id: 'cleaning', relation: 'supports_need', evidence_ids: [evidenceId], text: 'Matches the requested cleaning service.' }],
  caveats: [{ code: 'availability_unknown', message: 'Confirm availability with the provider.' }],
  evidence_ids: [evidenceId],
  observed_at: '2026-10-31T00:00:00Z',
  expires_at: '2026-11-30T00:00:00Z',
};

async function show(response: PublicResponse, props: Partial<React.ComponentProps<typeof AiReply>> = {}) {
  return await render(<I18nextProvider i18n={i18n}><AiReply response={response} active disabled={false} answer={jest.fn()} {...props} /></I18nextProvider>);
}

beforeEach(async () => {
  jest.clearAllMocks();
  await i18n.changeLanguage('en');
});

it('shows a known clarification once without the generic preface or field list', async () => {
  const answer = jest.fn();
  const response: PublicResponse = {
    status: 'clarification',
    clarification: { question: 'How urgent is the work?', missing_fields: ['urgency'], options: ['Low', 'Normal', 'High'] },
    message: 'Please answer the task question to continue.',
    next_action: 'answer_clarification', task_revision: 1,
    metadata: { prompt_version: null, schema_version: 'ai-v3-phase3-decision-v1' },
  };
  await show(response, { answer });

  expect(screen.queryByText('Please answer the task question to continue.')).toBeNull();
  expect(screen.queryByText(/Details to confirm/)).toBeNull();
  expect(screen.getAllByText('How urgent is the work?')).toHaveLength(1);
  await fireEvent.press(screen.getByText('High'));
  expect(answer).toHaveBeenCalledWith('High');
});

it('keeps recommendation order and navigation while moving result notes behind disclosure', async () => {
  const response: PublicResponse = {
    status: 'recommendations', clarification: null,
    recommendations: [recommendation, { ...recommendation, rank: 2, provider_id: '55555555-5555-4555-8555-555555555555', service_id: '66666666-6666-4666-8666-666666666666', business_name: 'Second Cleaning' }],
    message: 'Grounded provider options for your task. Reference prices require a quote.', next_action: 'contact_provider', task_revision: 2,
    coverage: { basis: 'eligible_database_subset', search_complete: false },
    caveats: [{ code: 'approximate_location', message: 'Approximate location was used.' }],
    metadata: { prompt_version: null, schema_version: 'ai-v3-phase4-decision-v1' },
  };
  await show(response, { conversationId });

  expect(screen.getByText('Suggested matches')).toBeTruthy();
  expect(screen.queryByText(response.message)).toBeNull();
  expect(screen.queryByText('Option 1')).toBeNull();
  const providers = screen.getAllByText(/Cleaning$/).map(node => node.props.children);
  expect(providers).toEqual(expect.arrayContaining(['Clear View Cleaning', 'Second Cleaning']));
  expect(screen.queryByText(/Approximate location was used/)).toBeNull();

  await fireEvent.press(screen.getByText('About these matches'));
  expect(screen.getByText(/coarse area centre/)).toBeTruthy();

  await fireEvent.press(screen.getAllByText('Why this match?')[0]);
  expect(screen.getByText('Why this option')).toBeTruthy();
  expect(screen.queryByText(/Availability has not been established for this task/)).toBeNull();
  await fireEvent.press(screen.getByText('Evidence and limitations'));
  expect(screen.getByText(/Availability has not been established for this task/)).toBeTruthy();

  await fireEvent.press(screen.getAllByText('View current service')[0]);
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/(tabs)/provider-service',
    params: { providerId, serviceId, fromAssistant: '1', assistantConversationId: conversationId },
  });
});
