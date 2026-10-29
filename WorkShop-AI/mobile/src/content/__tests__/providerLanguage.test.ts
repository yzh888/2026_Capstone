import i18n from '../../i18n';
import { profileSaveCopy } from '../profileSave';
import { providerTourCopy } from '../providerTour';
import { verificationCopy } from '../providerVerification';
import { verificationResultCopy } from '../verificationResults';

jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

afterEach(async () => { jest.restoreAllMocks(); await i18n.changeLanguage('en'); });

it('uses the selected app language for saved feedback and verification states', async () => {
  const systemLocale = jest.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions');
  const options = new Intl.DateTimeFormat('en-NZ').resolvedOptions();
  systemLocale.mockReturnValue({ ...options, locale: 'en-NZ' });
  await i18n.changeLanguage('tr');
  expect(profileSaveCopy('businessSaved')).toBe('İşletme bilgileri kaydedildi.');
  expect(verificationResultCopy('verified')).toBe('Onaylandı');
  expect(verificationCopy('pending')).toBe('Beklemede');
  expect(verificationCopy('This field is required for verification.')).toBe('Bu alan doğrulama için zorunludur.');
});

it('keeps English feedback when the device is Turkish but the app is set to English', async () => {
  const systemLocale = jest.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions');
  const options = new Intl.DateTimeFormat('tr-TR').resolvedOptions();
  systemLocale.mockReturnValue({ ...options, locale: 'tr-TR' });
  await i18n.changeLanguage('en');
  expect(profileSaveCopy('profileSaved')).toBe('Profile changes saved.');
  expect(verificationResultCopy('inactive')).toBe('An active provider account is required to submit an application.');
  expect(verificationCopy('Select documents')).toBe('Select documents');
});

it('supports explicit language overrides and switching back to English', async () => {
  await i18n.changeLanguage('tr');
  expect(profileSaveCopy('save', 'en')).toBe('Save');
  expect(verificationResultCopy('pending', 'en')).toBe('Pending review');
  await i18n.changeLanguage('en');
  expect(profileSaveCopy('save')).toBe('Save');
  expect(verificationCopy('Select documents')).toBe('Select documents');
});

it('preserves unknown server messages and user content', async () => {
  await i18n.changeLanguage('tr');
  for (const message of ['My business note is in English.', 'Özel belge notum', 'Kadıköy, Istanbul', 'MERSIS-123']) {
    expect(verificationCopy(message)).toBe(message);
  }
  expect(verificationCopy('Esnaf')).toBe('Esnaf');
  expect(verificationCopy('Tacir')).toBe('Tacir');
});

it('keeps translated native tour targets aligned with the existing tab labels', async () => {
  await i18n.changeLanguage('tr');
  const copy = providerTourCopy();
  expect(copy.steps.map(step => step.target)).toEqual([
    i18n.t('tabs.providerProfileLabel'), i18n.t('tabs.providerServicesLabel'),
    i18n.t('tabs.providerProfileLabel'), i18n.t('tabs.providerDashboardLabel'),
  ]);
  expect(copy.steps[0].title).toBe('İşletme profiliniz');
  expect(copy.steps[2].hint).toBe('Müsaitlik bölümünü Profil içinde bulabilirsiniz.');
  expect(copy.progress(2)).toBe('Adım 3 / 4');
  expect(copy.skip).toBe('Turu atla');
  expect(providerTourCopy('en').steps[0].target).toBe('Provider profile');
});
