// Currencies a service can be listed in. Every code is a Stripe-supported
// presentment currency, and amounts are stored in that currency's ISO 4217
// minor units (JPY and KRW have none). Keep this list in sync with
// backend/src/utils/currency.js and the copy in the other client app.
export const SUPPORTED_CURRENCIES = [
  'TRY', 'USD', 'EUR', 'GBP', 'AUD', 'NZD', 'CAD', 'CHF', 'JPY', 'CNY', 'HKD', 'SGD', 'INR', 'KRW',
] as const;

export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

// Used when no region can be read. Existing listings are in lira.
export const DEFAULT_CURRENCY: SupportedCurrency = 'TRY';

export function isSupportedCurrency(value: unknown): value is SupportedCurrency {
  return typeof value === 'string' && (SUPPORTED_CURRENCIES as readonly string[]).includes(value);
}

/** Normalises a code such as " aud " and returns it only when it is supported. */
export function parseSupportedCurrency(value: string | null | undefined): SupportedCurrency | null {
  const code = value?.trim().toUpperCase();
  return isSupportedCurrency(code) ? code : null;
}

const EURO_REGIONS = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'EE', 'FI', 'FR', 'DE', 'GR', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PT', 'SK', 'SI', 'ES',
  'AD', 'MC', 'SM', 'VA', 'ME', 'XK',
];

const REGION_CURRENCY: Record<string, SupportedCurrency> = {
  TR: 'TRY', US: 'USD', GB: 'GBP', AU: 'AUD', NZ: 'NZD', CA: 'CAD', CH: 'CHF', LI: 'CHF',
  JP: 'JPY', CN: 'CNY', HK: 'HKD', SG: 'SGD', IN: 'INR', KR: 'KRW',
  ...Object.fromEntries(EURO_REGIONS.map((region) => [region, 'EUR' as const])),
};

// IANA time zones for the regions above. The device time zone says where the
// user is, which the interface language does not (an English browser in Istanbul).
const TIME_ZONE_REGION: Record<string, string> = {
  'Europe/Istanbul': 'TR', 'Asia/Istanbul': 'TR', Turkey: 'TR',
  'Europe/London': 'GB', 'Europe/Belfast': 'GB', GB: 'GB',
  'Pacific/Auckland': 'NZ', 'Pacific/Chatham': 'NZ', NZ: 'NZ',
  'Europe/Zurich': 'CH', 'Europe/Vaduz': 'LI',
  'Asia/Tokyo': 'JP', Japan: 'JP',
  'Asia/Shanghai': 'CN', 'Asia/Chongqing': 'CN', 'Asia/Harbin': 'CN', 'Asia/Urumqi': 'CN', PRC: 'CN',
  'Asia/Hong_Kong': 'HK', Hongkong: 'HK',
  'Asia/Singapore': 'SG', Singapore: 'SG',
  'Asia/Kolkata': 'IN', 'Asia/Calcutta': 'IN',
  'Asia/Seoul': 'KR', ROK: 'KR',
  'Europe/Vienna': 'AT', 'Europe/Brussels': 'BE', 'Europe/Sofia': 'BG', 'Europe/Zagreb': 'HR',
  'Asia/Nicosia': 'CY', 'Asia/Famagusta': 'CY', 'Europe/Nicosia': 'CY', 'Europe/Tallinn': 'EE', 'Europe/Helsinki': 'FI',
  'Europe/Paris': 'FR', 'Europe/Berlin': 'DE', 'Europe/Busingen': 'DE', 'Europe/Athens': 'GR', 'Europe/Dublin': 'IE',
  'Europe/Rome': 'IT', 'Europe/Riga': 'LV', 'Europe/Vilnius': 'LT', 'Europe/Luxembourg': 'LU', 'Europe/Malta': 'MT',
  'Europe/Amsterdam': 'NL', 'Europe/Lisbon': 'PT', 'Atlantic/Madeira': 'PT', 'Atlantic/Azores': 'PT',
  'Europe/Bratislava': 'SK', 'Europe/Ljubljana': 'SI', 'Europe/Madrid': 'ES', 'Atlantic/Canary': 'ES', 'Africa/Ceuta': 'ES',
  'Europe/Andorra': 'AD', 'Europe/Monaco': 'MC', 'Europe/San_Marino': 'SM', 'Europe/Vatican': 'VA', 'Europe/Podgorica': 'ME',
  'America/New_York': 'US', 'America/Chicago': 'US', 'America/Denver': 'US', 'America/Los_Angeles': 'US',
  'America/Phoenix': 'US', 'America/Anchorage': 'US', 'America/Juneau': 'US', 'America/Sitka': 'US', 'America/Nome': 'US',
  'America/Yakutat': 'US', 'America/Metlakatla': 'US', 'America/Adak': 'US', 'America/Boise': 'US', 'America/Detroit': 'US',
  'America/Menominee': 'US', 'Pacific/Honolulu': 'US',
  'America/Toronto': 'CA', 'America/Vancouver': 'CA', 'America/Edmonton': 'CA', 'America/Winnipeg': 'CA',
  'America/Halifax': 'CA', 'America/St_Johns': 'CA', 'America/Regina': 'CA', 'America/Moncton': 'CA',
  'America/Whitehorse': 'CA', 'America/Yellowknife': 'CA', 'America/Iqaluit': 'CA', 'America/Glace_Bay': 'CA',
  'America/Goose_Bay': 'CA', 'America/Swift_Current': 'CA', 'America/Dawson_Creek': 'CA', 'America/Creston': 'CA',
  'America/Fort_Nelson': 'CA', 'America/Dawson': 'CA', 'America/Inuvik': 'CA', 'America/Cambridge_Bay': 'CA',
  'America/Rankin_Inlet': 'CA', 'America/Resolute': 'CA', 'America/Atikokan': 'CA', 'America/Montreal': 'CA',
};

const TIME_ZONE_PREFIX_REGION: [string, string][] = [
  ['Australia/', 'AU'], ['Canada/', 'CA'], ['US/', 'US'],
  ['America/Indiana/', 'US'], ['America/Kentucky/', 'US'], ['America/North_Dakota/', 'US'],
];

export function regionFromTimeZone(timeZone: string | null | undefined): string | null {
  if (!timeZone) return null;
  return TIME_ZONE_REGION[timeZone]
    ?? TIME_ZONE_PREFIX_REGION.find(([prefix]) => timeZone.startsWith(prefix))?.[1]
    ?? null;
}

/** Reads the region subtag of a BCP 47 tag such as "en-AU" or "zh-Hans-CN". */
export function regionFromLocale(locale: string | null | undefined): string | null {
  const match = /^[a-z]{2,3}(?:[-_][a-z]{4})?[-_]([a-z]{2})(?:[-_]|$)/i.exec(locale?.trim() ?? '');
  return match ? match[1].toUpperCase() : null;
}

export function currencyForRegion(region: string | null | undefined): SupportedCurrency | null {
  return region ? REGION_CURRENCY[region.toUpperCase()] ?? null : null;
}

// React Native has no navigator.languages; Intl reports the device locale.
function deviceLocales(): readonly string[] {
  try {
    const locale = Intl.DateTimeFormat().resolvedOptions().locale;
    return locale ? [locale] : [];
  } catch {
    return [];
  }
}

function deviceTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/**
 * The currency of the region the user is in: the device time zone first, then
 * the region of the preferred locales, then the platform default.
 */
export function regionCurrency(
  timeZone: string | null | undefined = deviceTimeZone(),
  locales: readonly string[] = deviceLocales(),
): SupportedCurrency {
  const fromTimeZone = currencyForRegion(regionFromTimeZone(timeZone));
  if (fromTimeZone) return fromTimeZone;
  for (const locale of locales) {
    const fromLocale = currencyForRegion(regionFromLocale(locale));
    if (fromLocale) return fromLocale;
  }
  return DEFAULT_CURRENCY;
}
