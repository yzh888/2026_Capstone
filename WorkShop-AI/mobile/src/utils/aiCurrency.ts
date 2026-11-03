import { formatLocale } from '../i18n';

function localizedDigits(value: string, locale: string) {
  const plain = new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 0 });
  const digits = Array.from({ length: 10 }, (_, digit) => plain.format(digit));
  return [...value].map(digit => digits[digit.charCodeAt(0) - 48]).join('');
}

function localizedInteger(value: string, locale: string) {
  const sampleParts = new Intl.NumberFormat(locale, { useGrouping: true, maximumFractionDigits: 0 })
    .formatToParts(123456789012345);
  const chunks = sampleParts.filter(part => part.type === 'integer').map(part => part.value.length);
  const separator = sampleParts.find(part => part.type === 'group')?.value;
  const primary = chunks.at(-1) ?? value.length;
  const secondary = chunks.at(-2) ?? primary;
  const groups: string[] = [];
  for (let end = value.length, size = primary; end > 0; size = secondary) {
    const start = Math.max(0, end - size);
    groups.unshift(value.slice(start, end));
    end = start;
  }
  return groups.map(group => localizedDigits(group, locale)).join(separator ?? '');
}

/** Preserve integer minor units, including API strings larger than Number.MAX_SAFE_INTEGER. */
export function formatMinorCurrencyExact(priceMinor: number | string, currency = 'TRY', locale: string = formatLocale(), fractionDigits?: number) {
  if (typeof priceMinor === 'string' ? !/^-?\d+$/.test(priceMinor) : !Number.isSafeInteger(priceMinor)) {
    throw new Error('Use an integer minor-unit amount.');
  }
  const amount = BigInt(priceMinor);
  const formatter = new Intl.NumberFormat(locale, { style: 'currency', currency,
    ...(fractionDigits === undefined ? {} : { minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits }),
  });
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  const scale = 10n ** BigInt(digits);
  const absolute = amount < 0n ? -amount : amount;
  const whole = localizedInteger(String(absolute / scale), locale);
  const fraction = digits ? String(absolute % scale).padStart(digits, '0') : '';
  const localizedFraction = localizedDigits(fraction, locale);
  let integerWritten = false;
  return formatter.formatToParts(amount < 0n ? -0 : 0).map(part => {
    if (part.type === 'integer') {
      if (integerWritten) return '';
      integerWritten = true;
      return whole;
    }
    if (part.type === 'group') return '';
    if (part.type === 'fraction') return localizedFraction;
    return part.value;
  }).join('');
}

