import { locationAutocompleteStyles as styles } from '@/src/styles';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';

import { searchApi } from '@/src/api/search';
import { colors } from '@/src/theme';
import type { LocationSuggestion, SearchLocation } from '@/src/types/search';

interface LocationAutocompleteProps {
  value: SearchLocation | null;
  onChange(location: SearchLocation | null): void;
  placeholder?: string;
  // Only show suggestions of these Geoapify result types (for example city or suburb).
  allowedResultTypes?: readonly string[];
  // Receives the full selected suggestion, including its selectionToken.
  onSelectSuggestion?(suggestion: LocationSuggestion): void;
  preserveInputOnInvalidate?: boolean;
}

export function LocationAutocomplete({ value, onChange, placeholder, allowedResultTypes, onSelectSuggestion, preserveInputOnInvalidate = false }: LocationAutocompleteProps) {
  const { t } = useTranslation();
  const invalidatedByTyping = useRef(false);
  const [input, setInput] = useState(value?.label ?? '');
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');

  useEffect(() => {
    if (invalidatedByTyping.current && value === null) { invalidatedByTyping.current = false; return; }
    setInput(value?.label ?? '');
  }, [value?.label]);

  useEffect(() => {
    const query = input.trim();
    if (value?.label === query || query.length < 3) {
      setSuggestions([]);
      setStatus('idle');
      return undefined;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => {
      setStatus('loading');
      searchApi
        // A restricted list is a service-area search, so the backend filters too.
        .locationSuggestions(query, controller.signal, allowedResultTypes ? 'service_area' : undefined)
        .then(({ suggestions: nextSuggestions }) => {
          setSuggestions(allowedResultTypes
            ? nextSuggestions.filter((suggestion) =>
              suggestion.resultType !== null && allowedResultTypes.includes(suggestion.resultType))
            : nextSuggestions);
          setStatus('success');
        })
        .catch((error: unknown) => {
          if (error instanceof Error && error.name === 'AbortError') return;
          setSuggestions([]);
          setStatus('error');
        });
    }, 300);

    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [input, value?.label]);

  const updateInput = (nextValue: string) => {
    setInput(nextValue);
    setSuggestions([]);
    setStatus('idle');
    if (value) { invalidatedByTyping.current = preserveInputOnInvalidate; onChange(null); }
  };

  const chooseSuggestion = (suggestion: LocationSuggestion) => {
    setInput(suggestion.label);
    setSuggestions([]);
    setStatus('idle');
    onChange({
      placeId: suggestion.placeId,
      label: suggestion.label,
      latitude: suggestion.latitude,
      longitude: suggestion.longitude,
    });
    onSelectSuggestion?.(suggestion);
  };

  return (
    <View>
      <View style={styles.inputRow}>
        <MaterialIcons color={colors.primary} name="location-on" size={21} />
        <TextInput
          accessibilityLabel={t('search.home.locationAria')}
          autoCapitalize="words"
          onChangeText={updateInput}
          placeholder={placeholder ?? t('search.locationAutocomplete.placeholder')}
          placeholderTextColor={colors.muted}
          returnKeyType="done"
          style={styles.input}
          value={input}
        />
        {status === 'loading' ? (
          <ActivityIndicator accessibilityLabel={t('search.locationAutocomplete.searching')} color={colors.primary} size="small" />
        ) : null}
        {input ? (
          <Pressable
            accessibilityLabel={t('search.locationAutocomplete.clear')}
            hitSlop={10}
            onPress={() => {
              setInput('');
              setSuggestions([]);
              setStatus('idle');
              onChange(null);
            }}>
            <MaterialIcons color={colors.muted} name="close" size={20} />
          </Pressable>
        ) : null}
      </View>

      {status === 'error' ? (
        <Text style={styles.error}>{t('search.locationAutocomplete.error')}</Text>
      ) : null}
      {status === 'success' && suggestions.length === 0 ? (
        <Text style={styles.note}>{t('search.locationAutocomplete.noMatches')}</Text>
      ) : null}
      {suggestions.length > 0 ? (
        <View style={styles.suggestions}>
          {suggestions.map((suggestion) => (
            <Pressable
              accessibilityRole="button"
              key={suggestion.placeId}
              onPress={() => chooseSuggestion(suggestion)}
              style={({ pressed }) => [styles.suggestion, pressed && styles.suggestionPressed]}>
              <MaterialIcons color={colors.muted} name="place" size={19} />
              <View style={styles.suggestionCopy}>
                <Text style={styles.suggestionTitle}>{suggestion.mainText || suggestion.label}</Text>
                {suggestion.secondaryText ? (
                  <Text numberOfLines={1} style={styles.suggestionSubtitle}>
                    {suggestion.secondaryText}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          ))}
          <Text style={styles.attribution}>
            {t('search.locationAutocomplete.poweredBy')} · {t('search.locationAutocomplete.osm')}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
