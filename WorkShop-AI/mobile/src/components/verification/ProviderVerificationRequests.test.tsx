import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';
import i18n from '../../i18n';
import type { ProviderWorkspace } from '../../api/provider';
import { ProviderVerification } from './ProviderVerification';

// Uses the real hook and API client. Only fetch is replaced.
jest.mock('@expo/vector-icons/MaterialIcons', () => 'Icon');
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'account-1', accountStatus: 'active' } }) }));

const providerId = '11111111-1111-4111-8111-111111111111';
const locationId = '22222222-2222-4222-8222-222222222222';
const newId = '33333333-3333-4333-8333-333333333333';
const oldId = '44444444-4444-4444-8444-444444444444';
const details = { entityType: 'individual', commercialStatus: 'non_merchant', legalName: 'Sample Legal Name', tradeName: null, registeredBrandName: null, taxOffice: null, taxNumber: null, mersisNumber: null, kepAddress: null, registeredLocationId: locationId };
const data = { provider: { id: providerId, userId: 'account-1', verificationStatus: 'verified' }, credentials: [
  { id: newId, providerId, verificationStatus: 'pending', credentialName: 'Sample certificate', credentialTypeCode: 'qualification', expiryDate: null },
  { id: oldId, providerId, verificationStatus: 'verified', credentialName: 'Old certificate', credentialTypeCode: 'qualification', expiryDate: null },
] } as unknown as ProviderWorkspace;

const fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
  const method = init?.method || 'GET';
  let body: unknown;
  if (url.endsWith('/providers/me/business-details') && method === 'GET') body = { businessDetails: details };
  else if (url.includes('/providers/me/verification-submissions') && method === 'GET') body = { submissions: [], pagination: { page: 1, limit: 1, total: 0, totalPages: 0 } };
  else if (url.endsWith('/providers/me/verification-submissions') && method === 'POST') body = { submission: { id: 'application-1', providerId, status: 'pending', submittedAt: new Date().toISOString(), reviewedAt: null, rejectionReason: null, reviewNote: null, provider: { verificationStatus: 'verified' } } };
  else throw new Error(`Unexpected request: ${method} ${url}`);
  return { ok: true, status: 200, headers: { get: () => null }, json: async () => body } as unknown as Response;
});
const calls = (method: string) => fetchMock.mock.calls.filter(([, init]) => (init?.method || 'GET') === method);

beforeEach(async () => {
  global.fetch = fetchMock as unknown as typeof fetch;
  fetchMock.mockClear();
  await i18n.changeLanguage('en');
});
afterEach(async () => { await i18n.changeLanguage('en'); });

async function mount() {
  await render(<I18nextProvider i18n={i18n}><ProviderVerification data={data} locations={[{ id: locationId, city: 'Kadıköy', district: null }]} onStatus={jest.fn()} /></I18nextProvider>);
  await screen.findByDisplayValue('Sample Legal Name');
}

it('keeps an unsaved draft and sends no extra requests when the language changes', async () => {
  await mount();
  await fireEvent.changeText(screen.getByLabelText('Legal name'), 'Draft Legal Name');
  const reads = calls('GET').length;
  await act(async () => { await i18n.changeLanguage('tr'); });
  expect(screen.getByDisplayValue('Draft Legal Name')).toBeTruthy();
  expect(screen.getByLabelText('Yasal ad veya unvan')).toBeTruthy();
  expect(screen.getByText('Başvuru göndermeden önce işletme bilgilerinizi kaydedin.')).toBeTruthy();
  await act(async () => { await i18n.changeLanguage('en'); });
  expect(screen.getByDisplayValue('Draft Legal Name')).toBeTruthy();
  expect(calls('GET')).toHaveLength(reads);
  expect(calls('PUT')).toHaveLength(0);
  expect(calls('POST')).toHaveLength(0);
});

it('keeps selected documents and replacements across a language switch and submits once', async () => {
  await mount();
  await fireEvent.press(screen.getByText('Submit for verification'));
  await fireEvent.press(screen.getByLabelText('Sample certificate, Pending'));
  await fireEvent.press(screen.getByLabelText('Old certificate'));
  const reads = calls('GET').length;
  await act(async () => { await i18n.changeLanguage('tr'); });
  expect(screen.getByText('Belgeleri seç')).toBeTruthy();
  expect(screen.getByText('Seçilen belgeler: 1 / 20')).toBeTruthy();
  expect(screen.getByLabelText('Sample certificate, Beklemede').props.accessibilityState.checked).toBe(true);
  expect(screen.getByLabelText('Old certificate').props.accessibilityState.checked).toBe(true);
  expect(screen.getByLabelText('Bir belgeyi değiştirme').props.accessibilityState.checked).toBe(false);
  expect(calls('GET')).toHaveLength(reads);
  expect(calls('POST')).toHaveLength(0);
  await fireEvent.press(screen.getByText('Gönderimi onayla'));
  await screen.findByText('Başvuru gönderildi.');
  expect(calls('POST')).toHaveLength(1);
  expect(JSON.parse(String(calls('POST')[0][1]?.body))).toEqual({ credentials: [{ credentialId: newId, replacesCredentialId: oldId }] });
  expect(calls('PUT')).toHaveLength(0);
});
