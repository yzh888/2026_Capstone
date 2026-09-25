import { searchFiltersModalStyles as styles } from '@/src/styles';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useEffect, useState } from 'react';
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

interface SearchFiltersModalProps {
  categories: Category[];
  params: SearchRouteParams;
  visible: boolean;
  onApply(params: SearchRouteParams): void;
  onClose(): void;
}

function majorValue(minor?: string) {
  if (!minor) return '';
  const number = Number(minor);
  return Number.isFinite(number) ? String(number / 100) : '';
}

function toMinor(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return null;
  return String(Math.round(Number(trimmed) * 100));
}

function locationFromParams(params: SearchRouteParams): SearchLocation | null {
  const latitude = Number(params.lat);
  const longitude = Number(params.lng);
  if (!params.location || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return { label: params.location, latitude, longitude };
}

export function SearchFiltersModal({ categories, params, visible, onApply, onClose }: SearchFiltersModalProps) {
  const [categoryId, setCategoryId] = useState(params.categoryId ?? '');
  const [location, setLocation] = useState<SearchLocation | null>(() => locationFromParams(params));
  const [radiusKm, setRadiusKm] = useState(params.radiusKm ?? '10');
  const [minPrice, setMinPrice] = useState(() => majorValue(params.minPrice));
  const [maxPrice, setMaxPrice] = useState(() => majorValue(params.maxPrice));
  const [minRating, setMinRating] = useState(params.minRating ?? '');
  const [availableOn, setAvailableOn] = useState(params.availableOn ?? '');
  const [availableTime, setAvailableTime] = useState(params.availableTime ?? '');
  const [verified, setVerified] = useState(params.verificationStatus === 'verified');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) return;
    setCategoryId(params.categoryId ?? '');
    setLocation(locationFromParams(params));
    setRadiusKm(params.radiusKm ?? '10');
    setMinPrice(majorValue(params.minPrice));
    setMaxPrice(majorValue(params.maxPrice));
    setMinRating(params.minRating ?? '');
    setAvailableOn(params.availableOn ?? '');
    setAvailableTime(params.availableTime ?? '');
    setVerified(params.verificationStatus === 'verified');
    setError('');
  }, [params, visible]);

  const apply = () => {
    const minPriceMinor = toMinor(minPrice);
    const maxPriceMinor = toMinor(maxPrice);
    if (minPriceMinor === null || maxPriceMinor === null) {
      setError('Use non-negative prices with up to two decimal places.');
      return;
    }
    if (minPriceMinor && maxPriceMinor && Number(maxPriceMinor) < Number(minPriceMinor)) {
      setError('Maximum price must be at least the minimum price.');
      return;
    }
    if (availableOn && !/^\d{4}-\d{2}-\d{2}$/.test(availableOn)) {
      setError('Use YYYY-MM-DD for the availability date.');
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
              <Text style={styles.eyebrow}>REFINE RESULTS</Text>
              <Text style={styles.title}>Filters</Text>
            </View>
            <Pressable accessibilityLabel="Close filters" hitSlop={12} onPress={onClose}>
              <MaterialIcons color={colors.text} name="close" size={28} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <Text style={styles.sectionTitle}>Category</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.chipRow}>
                <FilterChip label="All" onPress={() => setCategoryId('')} selected={!categoryId} />
                {categories.map((category) => (
                  <FilterChip key={category.id} label={category.name} onPress={() => setCategoryId(category.id)} selected={categoryId === category.id} />
                ))}
              </View>
            </ScrollView>

            <Text style={styles.sectionTitle}>Location</Text>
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

            <Text style={styles.sectionTitle}>Price</Text>
            <View style={styles.twoColumns}>
              <Field label="Minimum" onChangeText={setMinPrice} placeholder="0" value={minPrice} />
              <Field label="Maximum" onChangeText={setMaxPrice} placeholder="Any" value={maxPrice} />
            </View>

            <Text style={styles.sectionTitle}>Rating</Text>
            <View style={styles.chipRow}>
              {[
                ['', 'Any'],
                ['4.5', '4.5+'],
                ['4', '4.0+'],
                ['3', '3.0+'],
              ].map(([value, label]) => (
                <FilterChip key={label} label={label} onPress={() => setMinRating(value)} selected={minRating === value} />
              ))}
            </View>

            <Text style={styles.sectionTitle}>Availability</Text>
            <Field
              keyboardType="numbers-and-punctuation"
              label="Date"
              onChangeText={(value) => {
                setAvailableOn(value);
                if (!value) setAvailableTime('');
              }}
              placeholder="YYYY-MM-DD"
              value={availableOn}
            />
            <View style={[styles.chipRow, !availableOn && styles.disabledRow]}>
              {[
                ['', 'Any time'],
                ['09:00', 'Morning'],
                ['14:00', 'Afternoon'],
                ['18:00', 'Evening'],
              ].map(([value, label]) => (
                <FilterChip
                  disabled={!availableOn}
                  key={label}
                  label={label}
                  onPress={() => setAvailableTime(value)}
                  selected={availableTime === value}
                />
              ))}
            </View>

            <View style={styles.switchRow}>
              <View style={styles.switchCopy}>
                <Text style={styles.switchTitle}>Verified providers only</Text>
                <Text style={styles.switchDescription}>Show providers with verified status.</Text>
              </View>
              <Switch
                onValueChange={setVerified}
                thumbColor={colors.white}
                trackColor={{ false: colors.border, true: colors.primary }}
                value={verified}
              />
            </View>

            {error ? <Text style={styles.error}>{error}</Text> : null}
          </ScrollView>

          <View style={styles.footer}>
            <Pressable onPress={clear} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>Clear all</Text>
            </Pressable>
            <Pressable onPress={apply} style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>Show results</Text>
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
