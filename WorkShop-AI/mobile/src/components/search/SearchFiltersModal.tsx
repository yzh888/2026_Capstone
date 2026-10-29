import { searchFiltersModalStyles as styles } from '@/src/styles';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LocationAutocomplete } from '@/src/components/search/LocationAutocomplete';
import { colors } from '@/src/theme';
import type { Category, SearchLocation, SearchRouteParams } from '@/src/types/search';
import { categoryLabel, formatRating, upperText } from '@/src/utils/searchText';
import { SUPPORTED_CURRENCIES, parseSupportedCurrency, regionCurrency } from '@/src/utils/currencies';
import { currencyFractionDigits, majorToMinorUnits } from '@/src/components/provider/quoteValidation';

// Option values are sent to the API unchanged; only the labels are translated.
const RATING_OPTIONS = ['', '4.5', '4', '3'];
const TIME_OPTIONS = [
  { value: '', labelKey: 'search.filters.anyTime' },
  { value: '09:00', labelKey: 'search.filters.morning' },
  { value: '14:00', labelKey: 'search.filters.afternoon' },
  { value: '18:00', labelKey: 'search.filters.evening' },
];

interface SearchFiltersModalProps {
  categories: Category[];
  params: SearchRouteParams;
  visible: boolean;
  onApply(params: SearchRouteParams): void;
  onClose(): void;
}

// Price filters only compare amounts in one currency. Without an explicit
// choice, that is the currency of the user's region.
function selectedCurrency(params: SearchRouteParams) {
  return parseSupportedCurrency(params.currency) ?? regionCurrency();
}

function majorValue(minor: string | undefined, currency: string) {
  if (!minor) return '';
  const number = Number(minor);
  return Number.isFinite(number) ? String(number / 10 ** currencyFractionDigits(currency)) : '';
}

/** undefined for an empty field, null for an amount the currency cannot represent. */
function toMinor(value: string, currency: string) {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const minor = majorToMinorUnits(trimmed, currencyFractionDigits(currency));
  return minor === null ? null : String(minor);
}

function locationFromParams(params: SearchRouteParams): SearchLocation | null {
  const latitude = Number(params.lat);
  const longitude = Number(params.lng);
  if (!params.location || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return { label: params.location, latitude, longitude };
}

export function SearchFiltersModal({ categories, params, visible, onApply, onClose }: SearchFiltersModalProps) {
  const { t } = useTranslation();
  const [categoryId, setCategoryId] = useState(params.categoryId ?? '');
  const [location, setLocation] = useState<SearchLocation | null>(() => locationFromParams(params));
  const [radiusKm, setRadiusKm] = useState(params.radiusKm ?? '10');
  const [currency, setCurrency] = useState<string>(() => selectedCurrency(params));
  const [minPrice, setMinPrice] = useState(() => majorValue(params.minPrice, selectedCurrency(params)));
  const [maxPrice, setMaxPrice] = useState(() => majorValue(params.maxPrice, selectedCurrency(params)));
  const [minRating, setMinRating] = useState(params.minRating ?? '');
  const [availableOn, setAvailableOn] = useState(params.availableOn ?? '');
  const [availableTime, setAvailableTime] = useState(params.availableTime ?? '');
  const [verified, setVerified] = useState(params.verificationStatus === 'verified');
  // Holds a translation key so the message follows a language change.
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) return;
    setCategoryId(params.categoryId ?? '');
    setLocation(locationFromParams(params));
    setRadiusKm(params.radiusKm ?? '10');
    const currentCurrency = selectedCurrency(params);
    setCurrency(currentCurrency);
    setMinPrice(majorValue(params.minPrice, currentCurrency));
    setMaxPrice(majorValue(params.maxPrice, currentCurrency));
    setMinRating(params.minRating ?? '');
    setAvailableOn(params.availableOn ?? '');
    setAvailableTime(params.availableTime ?? '');
    setVerified(params.verificationStatus === 'verified');
    setError('');
  }, [params, visible]);

  const apply = () => {
    const minPriceMinor = toMinor(minPrice, currency);
    const maxPriceMinor = toMinor(maxPrice, currency);
    if (minPriceMinor === null || maxPriceMinor === null) {
      setError('search.filters.priceInvalid');
      return;
    }
    if (minPriceMinor && maxPriceMinor && Number(maxPriceMinor) < Number(minPriceMinor)) {
      setError('search.filters.priceOrder');
      return;
    }
    if (availableOn && !/^\d{4}-\d{2}-\d{2}$/.test(availableOn)) {
      setError('search.mobile.filters.dateInvalid');
      return;
    }

    onApply({
      ...params,
      categoryId: categoryId || undefined,
      location: location?.label,
      lat: location ? String(location.latitude) : undefined,
      lng: location ? String(location.longitude) : undefined,
      radiusKm: location ? radiusKm : undefined,
      minPrice: minPriceMinor,
      maxPrice: maxPriceMinor,
      currency,
      minRating: minRating || undefined,
      availableOn: availableOn || undefined,
      availableTime: availableOn && availableTime ? availableTime : undefined,
      verificationStatus: verified ? 'verified' : undefined,
      sort: !location && params.sort === 'distance_asc' ? undefined : params.sort,
      page: '1',
    });
  };

  const clear = () => {
    setCategoryId('');
    setLocation(null);
    setRadiusKm('10');
    setCurrency(regionCurrency());
    setMinPrice('');
    setMaxPrice('');
    setMinRating('');
    setAvailableOn('');
    setAvailableTime('');
    setVerified(false);
    setError('');
  };

  return (
    <Modal animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet" visible={visible}>
      <SafeAreaView style={styles.safe}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.safe}>
          <View style={styles.header}>
            <View>
              <Text style={styles.eyebrow}>{upperText(t('search.filters.eyebrow'))}</Text>
              <Text style={styles.title}>{t('search.filters.title')}</Text>
            </View>
            <Pressable accessibilityLabel={t('search.mobile.filters.close')} hitSlop={12} onPress={onClose}>
              <MaterialIcons color={colors.text} name="close" size={28} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <Text style={styles.sectionTitle}>{t('search.filters.category')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.chipRow}>
                <FilterChip label={t('search.mobile.filters.all')} onPress={() => setCategoryId('')} selected={!categoryId} />
                {categories.map((category) => (
                  <FilterChip key={category.id} label={categoryLabel(category.name, category.slug)} onPress={() => setCategoryId(category.id)} selected={categoryId === category.id} />
                ))}
              </View>
            </ScrollView>

            <Text style={styles.sectionTitle}>{t('search.common.location')}</Text>
            <LocationAutocomplete onChange={setLocation} value={location} />
            {location ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.radiusRow}>
                <View style={styles.chipRow}>
                  {['5', '10', '20', '50'].map((value) => (
                    <FilterChip key={value} label={`${value} km`} onPress={() => setRadiusKm(value)} selected={radiusKm === value} />
                  ))}
                </View>
              </ScrollView>
            ) : null}

            <Text style={styles.sectionTitle}>{t('search.mobile.filters.price')}</Text>
            <ScrollView accessibilityLabel={t('search.filters.currency')} horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.chipRow}>
                {SUPPORTED_CURRENCIES.map((code) => (
                  <FilterChip key={code} label={code} onPress={() => setCurrency(code)} selected={currency === code} />
                ))}
              </View>
            </ScrollView>
            <View style={styles.twoColumns}>
              <Field label={t('search.filters.minPrice')} onChangeText={setMinPrice} placeholder="0" value={minPrice} />
              <Field label={t('search.filters.maxPrice')} onChangeText={setMaxPrice} placeholder={t('search.filters.maxPlaceholder')} value={maxPrice} />
            </View>

            <Text style={styles.sectionTitle}>{t('search.filters.rating')}</Text>
            <View style={styles.chipRow}>
              {RATING_OPTIONS.map((value) => (
                <FilterChip
                  key={value || 'any'}
                  label={value ? `${formatRating(Number(value))}+` : t('search.filters.anyRating')}
                  onPress={() => setMinRating(value)}
                  selected={minRating === value}
                />
              ))}
            </View>

            <Text style={styles.sectionTitle}>{t('search.filters.availability')}</Text>
            <Field
              keyboardType="numbers-and-punctuation"
              label={t('search.mobile.filters.date')}
              onChangeText={(value) => {
                setAvailableOn(value);
                if (!value) setAvailableTime('');
              }}
              placeholder={t('search.mobile.filters.datePlaceholder')}
              value={availableOn}
            />
            <View style={[styles.chipRow, !availableOn && styles.disabledRow]}>
              {TIME_OPTIONS.map((option) => (
                <FilterChip
                  disabled={!availableOn}
                  key={option.labelKey}
                  label={t(option.labelKey)}
                  onPress={() => setAvailableTime(option.value)}
                  selected={availableTime === option.value}
                />
              ))}
            </View>

            <View style={styles.switchRow}>
              <View style={styles.switchCopy}>
                <Text style={styles.switchTitle}>{t('search.filters.verifiedOnly')}</Text>
                <Text style={styles.switchDescription}>{t('search.mobile.filters.verifiedDescription')}</Text>
              </View>
              <Switch
                accessibilityLabel={t('search.filters.verifiedOnly')}
                onValueChange={setVerified}
                thumbColor={colors.white}
                trackColor={{ false: colors.border, true: colors.primary }}
                value={verified}
              />
            </View>

            {error ? <Text style={styles.error}>{t(error)}</Text> : null}
          </ScrollView>

          <View style={styles.footer}>
            <Pressable onPress={clear} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>{t('search.filters.clearAll')}</Text>
            </Pressable>
            <Pressable onPress={apply} style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>{t('search.mobile.filters.showResults')}</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

function FilterChip({ disabled, label, onPress, selected }: { disabled?: boolean; label: string; onPress(): void; selected: boolean }) {
  return (
    <Pressable disabled={disabled} onPress={onPress} style={[styles.chip, selected && styles.chipSelected, disabled && styles.chipDisabled]}>
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </Pressable>
  );
}

function Field({ keyboardType = 'decimal-pad', label, onChangeText, placeholder, value }: { keyboardType?: 'decimal-pad' | 'numbers-and-punctuation'; label: string; onChangeText(value: string): void; placeholder: string; value: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput keyboardType={keyboardType} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={colors.muted} style={styles.input} value={value} />
    </View>
  );
}
