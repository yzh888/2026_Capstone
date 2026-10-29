import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { useEffect, useMemo, useState, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { searchApi } from '@/src/api/search';
import { useAuth } from '@/src/context/AuthContext';
import { formatLocale } from '@/src/i18n';
import { NotificationBell } from '@/src/screens/NotificationsScreen';
import { homeStyles as styles } from '@/src/styles';
import { colors, spacing } from '@/src/theme';
import type { Category, SearchResult } from '@/src/types/search';
import { categoryLabel, formatRating, upperText } from '@/src/utils/searchText';
import { currencyFractionDigits } from '@/src/components/provider/quoteValidation';

interface HomeScreenProps {
  bottomContentInset?: number;
}

type LoadStatus = 'loading' | 'success' | 'error';
type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

const CATEGORY_ICONS: Record<string, MaterialIconName> = {
  cleaning: 'cleaning-services',
  electrician: 'electrical-services',
  electrical: 'electrical-services',
  plumbing: 'plumbing',
  painting: 'format-paint',
  carpentry: 'carpenter',
  locksmith: 'key',
  babysitting: 'child-care',
  care: 'volunteer-activism',
};

function getCategoryIcon(category: Category): MaterialIconName {
  return CATEGORY_ICONS[category.slug.toLowerCase()] ?? 'home-repair-service';
}

function formatPrice(priceMinor: number, currency: string) {
  // Minor units per major unit depend on the currency (100 for TRY, 1 for JPY).
  const major = priceMinor / 10 ** currencyFractionDigits(currency);
  try {
    return new Intl.NumberFormat(formatLocale(), {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(major);
  } catch {
    return `${currency} ${major.toFixed(0)}`;
  }
}

function SectionHeader({ title }: { title: string }) {
  return (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>{title}</Text>
    </View>
  );
}

function SectionMessage({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.sectionMessage}>
      <MaterialIcons color={colors.muted} name="info-outline" size={20} />
      <Text style={styles.sectionMessageText}>{message}</Text>
      {onRetry ? (
        <Pressable accessibilityRole="button" onPress={onRetry}>
          <Text style={styles.retryText}>{t('search.states.retry')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export default function HomeScreen({ bottomContentInset = 0 }: HomeScreenProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [categories, setCategories] = useState<Category[]>([]);
  const [services, setServices] = useState<SearchResult[]>([]);
  const [categoryStatus, setCategoryStatus] = useState<LoadStatus>('loading');
  const [recommendationStatus, setRecommendationStatus] =
    useState<LoadStatus>('loading');
  const [categoryReloadKey, setCategoryReloadKey] = useState(0);
  const [recommendationReloadKey, setRecommendationReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    setCategoryStatus('loading');
    searchApi
      .categories(controller.signal)
      .then(({ categories: availableCategories }) => {
        setCategories(
          availableCategories.filter((category) => category.isActive).slice(0, 8),
        );
        setCategoryStatus('success');
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === 'AbortError') return;
        setCategoryStatus('error');
      });

    return () => controller.abort();
  }, [categoryReloadKey]);

  useEffect(() => {
    const controller = new AbortController();

    setRecommendationStatus('loading');
    searchApi
      .search({ limit: 12 }, controller.signal)
      .then(({ results }) => {
        setServices(results);
        setRecommendationStatus('success');
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === 'AbortError') return;
        setRecommendationStatus('error');
      });

    return () => controller.abort();
  }, [recommendationReloadKey]);

  const providers = useMemo(() => {
    const seenProviderIds = new Set<string>();
    return services.filter((service) => {
      if (seenProviderIds.has(service.providerId)) return false;
      seenProviderIds.add(service.providerId);
      return true;
    });
  }, [services]);

  const firstName = user?.displayName?.trim().split(/\s+/)[0];
  const retryCategories = () => setCategoryReloadKey((value) => value + 1);
  const retryRecommendations = () =>
    setRecommendationReloadKey((value) => value + 1);

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: bottomContentInset + spacing.xl },
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>{upperText(t('search.mobileHome.eyebrow'))}</Text>
            <Text style={styles.greeting}>
              {firstName ? t('search.mobileHome.greeting', { name: firstName }) : t('search.mobileHome.greetingNoName')}
            </Text>
            <Text style={styles.subtitle}>{t('search.mobileHome.subtitle')}</Text>
          </View>
          <NotificationBell />
        </View>

        <Pressable
          accessibilityLabel={t('search.mobileHome.searchShortcut')}
          accessibilityRole="button"
          onPress={() => router.push('/search')}
          style={({ pressed }) => [
            styles.searchShortcut,
            pressed && styles.pressed,
          ]}>
          <MaterialIcons color={colors.primary} name="search" size={24} />
          <Text style={styles.searchShortcutText}>{t('search.mobileHome.searchShortcut')}</Text>
          <MaterialIcons color={colors.muted} name="arrow-forward" size={21} />
        </Pressable>

        <Pressable accessibilityRole="button" accessibilityLabel={t('search.mobileHome.openAssistant')} onPress={() => router.push('/(tabs)/assistant')} style={styles.searchShortcut}>
          <MaterialIcons color={colors.primary} name="chat-bubble-outline" size={24} />
          <Text style={styles.searchShortcutText}>{t('search.mobileHome.askAi')}</Text>
          <MaterialIcons color={colors.muted} name="arrow-forward" size={21} />
        </Pressable>

        <View style={styles.section}>
          <SectionHeader title={t('search.mobileHome.browseCategories')} />
          {categoryStatus === 'loading' ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : categoryStatus === 'error' ? (
            <SectionMessage
              message={t('search.mobileHome.categoriesError')}
              onRetry={retryCategories}
            />
          ) : categories.length === 0 ? (
            <SectionMessage message={t('search.mobileHome.noCategories')} />
          ) : (
            <ScrollView
              contentContainerStyle={styles.horizontalContent}
              horizontal
              showsHorizontalScrollIndicator={false}>
              {categories.map((category) => (
                <Pressable
                  accessibilityLabel={t('search.mobileHome.browseCategory', { name: categoryLabel(category.name, category.slug) })}
                  accessibilityRole="button"
                  key={category.id}
                  onPress={() =>
                    router.push({
                      pathname: '/search-results',
                      params: { categoryId: category.id, page: '1' },
                    })
                  }
                  style={({ pressed }) => [
                    styles.categoryCard,
                    pressed && styles.pressed,
                  ]}>
                  <View style={styles.categoryIcon}>
                    <MaterialIcons
                      color={colors.primary}
                      name={getCategoryIcon(category)}
                      size={25}
                    />
                  </View>
                  <Text numberOfLines={2} style={styles.categoryName}>
                    {categoryLabel(category.name, category.slug)}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
        </View>

        <View style={styles.section}>
          <SectionHeader title={t('search.mobileHome.recommendedProviders')} />
          {recommendationStatus === 'loading' ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : recommendationStatus === 'error' ? (
            <SectionMessage
              message={t('search.mobileHome.providersError')}
              onRetry={retryRecommendations}
            />
          ) : providers.length === 0 ? (
            <SectionMessage message={t('search.mobileHome.noProviders')} />
          ) : (
            <ScrollView
              contentContainerStyle={styles.horizontalContent}
              horizontal
              showsHorizontalScrollIndicator={false}>
              {providers.slice(0, 8).map((provider) => (
                <Pressable
                  accessibilityLabel={t('search.mobileHome.viewItem', { name: provider.businessName })}
                  accessibilityRole="button"
                  key={provider.providerId}
                  onPress={() =>
                    router.push({
                      pathname: '/provider-service',
                      params: { providerId: provider.providerId },
                    })
                  }
                  style={({ pressed }) => [
                    styles.providerCard,
                    pressed && styles.pressed,
                  ]}>
                  <View style={styles.providerVisual}>
                    <Text style={styles.providerInitials}>
                      {upperText(provider.businessName.slice(0, 2))}
                    </Text>
                  </View>
                  <Text numberOfLines={1} style={styles.cardTitle}>
                    {provider.businessName}
                  </Text>
                  <Text numberOfLines={1} style={styles.cardMeta}>
                    {categoryLabel(provider.categoryName, provider.categorySlug)}
                  </Text>
                  <View style={styles.cardFooter}>
                    <View style={styles.ratingRow}>
                      <MaterialIcons color={colors.accent} name="star" size={17} />
                      <Text style={styles.ratingText}>{formatRating(provider.ratingAverage)}</Text>
                    </View>
                    {provider.verificationStatus === 'verified' ? (
                      <View style={styles.verifiedBadge}>
                        <MaterialIcons color={colors.primary} name="verified" size={15} />
                        <Text style={styles.verifiedText}>{t('search.common.verified')}</Text>
                      </View>
                    ) : null}
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          )}
        </View>

        <View style={styles.section}>
          <SectionHeader title={t('search.mobileHome.recommendedServices')} />
          {recommendationStatus === 'loading' ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : recommendationStatus === 'error' ? (
            <SectionMessage
              message={t('search.mobileHome.servicesError')}
              onRetry={retryRecommendations}
            />
          ) : services.length === 0 ? (
            <SectionMessage message={t('search.mobileHome.noServices')} />
          ) : (
            <ScrollView
              contentContainerStyle={styles.horizontalContent}
              horizontal
              showsHorizontalScrollIndicator={false}>
              {services.slice(0, 8).map((service) => (
                <Pressable
                  accessibilityLabel={t('search.mobileHome.viewItem', { name: service.title })}
                  accessibilityRole="button"
                  key={service.serviceId}
                  onPress={() =>
                    router.push({
                      pathname: '/provider-service',
                      params: {
                        providerId: service.providerId,
                        serviceId: service.serviceId,
                      },
                    })
                  }
                  style={({ pressed }) => [
                    styles.serviceCard,
                    pressed && styles.pressed,
                  ]}>
                  <View style={styles.serviceVisual}>
                    <MaterialIcons color={colors.primary} name="design-services" size={29} />
                    <Text style={styles.serviceCategory}>{categoryLabel(service.categoryName, service.categorySlug)}</Text>
                  </View>
                  <Text numberOfLines={2} style={styles.cardTitle}>
                    {service.title}
                  </Text>
                  <Text numberOfLines={1} style={styles.cardMeta}>
                    {service.businessName}
                  </Text>
                  <View style={styles.serviceFooter}>
                    <Text style={styles.priceText}>
                      {formatPrice(service.priceMinor, service.currency)}
                    </Text>
                    <MaterialIcons color={colors.primary} name="arrow-forward" size={19} />
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
