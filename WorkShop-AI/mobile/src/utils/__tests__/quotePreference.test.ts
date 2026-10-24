import i18n from '../../i18n';
import { businessDate, formatPreference, preferenceErrors, serviceTitleError } from '../quotePreference';

afterEach(async () => {
  await i18n.changeLanguage('en');
});

it('formats the preference label in English', () => {
  expect(formatPreference('2030-03-04', '09:00')).toBe(
    'Monday 4 March 2030, 09:00–12:00 (Australia/Sydney)',
  );
});

it('formats the preference label in Turkish', async () => {
  await i18n.changeLanguage('tr');
  expect(formatPreference('2030-03-04', '09:00')).toBe(
    '4 Mart 2030 Pazartesi, 09:00–12:00 (Australia/Sydney)',
  );
});

it('shows the translated prompt when no preference is chosen', async () => {
  expect(formatPreference('', '')).toBe('Choose a preferred date and time window.');
  await i18n.changeLanguage('tr');
  expect(formatPreference('', '')).toBe('Tercih ettiğiniz tarih ve zaman aralığını seçin.');
});

it('keeps the machine business date in YYYY-MM-DD form in every language', async () => {
  const now = new Date('2030-03-04T02:00:00Z');
  expect(businessDate(now)).toBe('2030-03-04');
  await i18n.changeLanguage('tr');
  expect(businessDate(now)).toBe('2030-03-04');
});

it('returns validation keys that translate in both languages', async () => {
  const errors = preferenceErrors('', '');
  expect(errors.preferredDate).toBe('requests.createSheet.validation.dateRequired');
  expect(i18n.t(errors.preferredDate!)).toBe('Choose a preferred date.');
  await i18n.changeLanguage('tr');
  expect(i18n.t(errors.preferredWindow!)).toBe('Tercih ettiğiniz zaman aralığını seçin.');
  expect(i18n.t(serviceTitleError('   ')!)).toBe('Bu hizmetin adı yok. Başka bir hizmet seçin.');
});
