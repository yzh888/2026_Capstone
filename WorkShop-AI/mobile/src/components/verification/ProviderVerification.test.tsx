import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';
import i18n from '../../i18n';
import type { ProviderWorkspace } from '../../api/provider';
import { useProviderVerification } from './useProviderVerification';
import { ProviderVerification } from './ProviderVerification';

jest.mock('@expo/vector-icons/MaterialIcons', () => 'Icon');
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'account-1', accountStatus: 'active' } }) }));
jest.mock('../../api/providerVerification', () => ({ providerVerificationApi: {} }));
jest.mock('./useProviderVerification', () => ({ useProviderVerification: jest.fn() }));

const providerId = '11111111-1111-4111-8111-111111111111';
const locationId = '22222222-2222-4222-8222-222222222222';
const newId = '33333333-3333-4333-8333-333333333333';
const oldId = '44444444-4444-4444-8444-444444444444';
const submittedAt = '2026-10-20T12:34:00Z';
const form = { entityType: 'individual', commercialStatus: 'non_merchant', legalName: 'Sample Legal Name', tradeName: '', registeredBrandName: '', taxOffice: '', taxNumber: '', mersisNumber: '', kepAddress: '', registeredLocationId: locationId };
const data = { provider: { id: providerId, userId: 'account-1', verificationStatus: 'verified' }, credentials: [
  { id: newId, providerId, verificationStatus: 'pending', credentialName: 'Sample certificate', credentialTypeCode: 'qualification', expiryDate: null },
  { id: oldId, providerId, verificationStatus: 'verified', credentialName: 'Save', credentialTypeCode: 'qualification', expiryDate: null },
] } as unknown as ProviderWorkspace;

beforeEach(async () => { await i18n.changeLanguage('en'); });
afterEach(async () => { await i18n.changeLanguage('en'); jest.clearAllMocks(); });

async function mount(open = false) {
  const state = { form, saved: form, errors: { legalName: 'This field is required for verification.' },
    businessReady: true, businessSaved: true, latestReady: true, latest: {
      id: 'application-1', status: 'rejected', submittedAt, reviewedAt: submittedAt,
      rejectionReason: 'Custom rejection reason in English.', reviewNote: 'Custom review note in English.',
    }, saving: false, submitting: false, open, selected: [newId], used: new Set<string>(),
    replacements: {}, save: jest.fn(), submit: jest.fn(), change: jest.fn(), toggle: jest.fn(), replace: jest.fn(), close: jest.fn(),
    loadHistory: jest.fn(), begin: jest.fn() };
  jest.mocked(useProviderVerification).mockReturnValue(state as unknown as ReturnType<typeof useProviderVerification>);
  await render(<I18nextProvider i18n={i18n}><ProviderVerification data={data} locations={[{ id: locationId, city: 'Pending', district: null }]} onStatus={jest.fn()} /></I18nextProvider>);
  return state;
}

it('updates saved feedback and verification labels while preserving the draft', async () => {
  const state = await mount();
  expect(screen.getByText('Business details')).toBeTruthy();
  await act(async () => { await i18n.changeLanguage('tr'); });
  expect(screen.getByText('İşletme bilgileri')).toBeTruthy();
  expect(screen.getByText('İşletme bilgileri kaydedildi.')).toBeTruthy();
  expect(screen.getByText('Bu alan doğrulama için zorunludur.')).toBeTruthy();
  expect(screen.getByLabelText('Kaydet')).toBeTruthy();
  expect(screen.getByDisplayValue('Sample Legal Name')).toBeTruthy();
  expect(state.form).toBe(form);
  expect(form.commercialStatus).toBe('non_merchant');
  expect(state.save).not.toHaveBeenCalled();
  expect(state.submit).not.toHaveBeenCalled();
  await act(async () => { await i18n.changeLanguage('en'); });
  expect(screen.getByText('Business details')).toBeTruthy();
  expect(screen.getByDisplayValue('Sample Legal Name')).toBeTruthy();
});

it('keeps user locations and notes unchanged while formatting dates in the selected language', async () => {
  await mount();
  await fireEvent.press(screen.getByLabelText('Select a location'));
  await act(async () => { await i18n.changeLanguage('tr'); });
  expect(screen.getByLabelText('Pending')).toBeTruthy();
  expect(screen.getByText('Custom rejection reason in English.')).toBeTruthy();
  expect(screen.getByText('Custom review note in English.')).toBeTruthy();
  expect(screen.getByText('Gönderim tarihi: ' + new Date(submittedAt).toLocaleString('tr-TR'))).toBeTruthy();
});

it('keeps user document names unchanged in the translated confirmation', async () => {
  const state = await mount(true);
  await act(async () => { await i18n.changeLanguage('tr'); });
  expect(screen.getByLabelText('Save')).toBeTruthy();
  expect(screen.getByLabelText('Bir belgeyi değiştirme')).toBeTruthy();
  expect(screen.getByDisplayValue('Sample Legal Name')).toBeTruthy();
  expect(state.submit).not.toHaveBeenCalled();
});
