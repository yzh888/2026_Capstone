import i18n from '../../../i18n';
import { majorToMinorUnits, validateQuoteDraft, type QuoteDraft } from '../quoteValidation';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

const now = new Date('2026-10-22T10:00:00Z');
const draft = (changes: Partial<QuoteDraft> = {}): QuoteDraft => ({
  amount: '150.50',
  message: '',
  expiresAt: null,
  proposedStartAt: null,
  proposedEndAt: null,
  ...changes,
});

afterEach(async () => {
  await i18n.changeLanguage('en');
});

it('converts typed amounts to canonical minor units, accepting a decimal comma', () => {
  expect(majorToMinorUnits('150.50', 2)).toBe(15050);
  expect(majorToMinorUnits('150,5', 2)).toBe(15050);
  expect(majorToMinorUnits('150', 0)).toBe(150);
  expect(majorToMinorUnits('1.234,50', 2)).toBeNull();
  expect(majorToMinorUnits('10.123', 2)).toBeNull();
});

it('returns the amount in minor units for a valid draft', () => {
  const result = validateQuoteDraft(draft({ amount: '99,90' }), 'TRY', now);
  expect(result).toEqual({ amountMinor: 9990, errors: {}, valid: true });
});

it('returns translation keys, not text, for invalid fields', () => {
  const result = validateQuoteDraft(
    draft({
      amount: '0',
      message: 'x'.repeat(3001),
      expiresAt: new Date('2026-10-21T10:00:00Z'),
      proposedStartAt: new Date('2026-10-25T12:00:00Z'),
    }),
    'TRY',
    now,
  );

  expect(result.valid).toBe(false);
  expect(result.errors).toEqual({
    amount: { key: 'providerWorkspace.quote.amountInvalid', values: { digits: 2 } },
    message: { key: 'requests.quoteForm.descriptionTooLong' },
    expiresAt: { key: 'requests.quoteForm.expiryInPast' },
    proposedEndAt: { key: 'requests.quoteForm.bothTimes' },
  });
});

it('shows a kept validation error in the language chosen afterwards', async () => {
  const { errors } = validateQuoteDraft(
    draft({
      proposedStartAt: new Date('2026-10-25T12:00:00Z'),
      proposedEndAt: new Date('2026-10-25T11:00:00Z'),
    }),
    'TRY',
    now,
  );
  const error = errors.proposedEndAt!;

  expect(i18n.t(error.key, error.values)).toBe('Alternative end time must be later than the start time.');
  await i18n.changeLanguage('tr');
  expect(i18n.t(error.key, error.values)).toBe('Alternatif bitiş zamanı başlangıç zamanından sonra olmalıdır.');
  const amount = validateQuoteDraft(draft({ amount: 'abc' }), 'TRY', now).errors.amount!;
  expect(i18n.t(amount.key, amount.values)).toBe('En fazla 2 ondalık basamaklı, sıfırdan büyük bir tutar girin.');
});
