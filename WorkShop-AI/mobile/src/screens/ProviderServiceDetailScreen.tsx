import { formatLocale } from '@/src/i18n';
import { ProviderRatings } from '@/src/components/ratings/Ratings';
import { providerServiceDetailStyles as styles } from '@/src/styles';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets, } from 'react-native-safe-area-context';

import { ApiError } from '@/src/api/client';
import { loadProviderDetail, resolvePublicMediaUrl } from '@/src/api/marketplace';
import { CreateServiceRequestSheet } from '@/src/components/requests/CreateServiceRequestSheet';
import { colors, spacing } from '@/src/theme';
import type { ProviderDetailData, Service } from '@/src/types/marketplace';
import { userMessageText, type UserMessage } from '@/src/utils/errors';
import { formatDate, formatMoney, formatNumber } from '@/src/utils/format';
import { categoryLabel, formatRating, initialsText, weekdayName } from '@/src/utils/searchText';
import { availabilityTimezone } from '@/src/utils/timezone';

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function displayTime(value: string) {
  return value.slice(0, 5);
}

export class RequestedServiceUnavailableError extends Error {}

/** A supplied service id is authoritative: never substitute another service from the same provider. */
export function resolveServiceSelection(data: ProviderDetailData, providerId: string, requestedServiceId?: string) {
  if (data.provider.id !== providerId || data.services.some(service => service.providerId !== providerId || service.status !== 'active')) {
    throw new Error('Provider detail identity is invalid.');
  }
  if (!requestedServiceId) return data.services[0]?.id ?? null;
  if (!data.services.some(service => service.id === requestedServiceId)) throw new RequestedServiceUnavailableError();
  return requestedServiceId;
}

function SectionHeading({ title, detail }: { title: string; detail?: string }) {
  return (
    <View style={styles.sectionHeading}>
      <View>
        <Text style={styles.sectionTitle}>{title}</Text>
        {detail ? <Text style={styles.sectionDetail}>{detail}</Text> : null}
      </View>
    </View>
  );
}

function EmptySection({ children }: { children: string }) {
  return (
    <View style={styles.emptySection}>
      <MaterialIcons color={colors.muted} name="info-outline" size={20} />
      <Text style={styles.emptyText}>{children}</Text>
    </View>
  );
}

function ServiceCard({
  category,
  onPress,
  selected,
  service,
}: {
  category: string;
  onPress: () => void;
  selected: boolean;
  service: Service;
}) {
  const { t } = useTranslation();
  return (
    <Pressable
      accessibilityLabel={t('serviceDetail.provider.selectService', { title: service.title })}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.serviceCard,
        selected && styles.serviceCardSelected,
        pressed && styles.pressed,
      ]}>
      <View style={[styles.serviceMark, selected && styles.serviceMarkSelected]}>
        <Text style={[styles.serviceMarkText, selected && styles.serviceMarkTextSelected]}>
          {initialsText(category)}
        </Text>
      </View>
      <View style={styles.serviceCardBody}>
        <Text numberOfLines={1} style={styles.serviceCategory}>{category.toLocaleUpperCase(formatLocale())}</Text>
        <Text numberOfLines={2} style={styles.serviceName}>{service.title}</Text>
        <Text style={styles.servicePrice}>{formatMoney(service.priceMinor, service.currency)}</Text>
      </View>
      <MaterialIcons
        color={selected ? colors.primary : colors.muted}
        name={selected ? 'check-circle' : 'chevron-right'}
        size={22}
      />
    </Pressable>
  );
}

export default function ProviderServiceDetailScreen() {
  const { t } = useTranslation();
  const rawParams = useLocalSearchParams<{
    providerId?: string | string[];
    serviceId?: string | string[];
    requestQuote?: string | string[];
    fromAssistant?: string | string[];
    assistantConversationId?: string | string[];
    fromSearchResults?: string | string[];
    searchReturnParams?: string | string[];
  }>();
  const providerId = firstValue(rawParams.providerId);
  const requestedServiceId = firstValue(rawParams.serviceId);
  const requestQuote = firstValue(rawParams.requestQuote) === '1';
  const fromAssistant = firstValue(rawParams.fromAssistant) === '1';
  const assistantConversationId = firstValue(rawParams.assistantConversationId);
  const fromSearchResults = firstValue(rawParams.fromSearchResults) === '1';
  const searchReturnParams = firstValue(rawParams.searchReturnParams);
  const tabBarHeight = useBottomTabBarHeight();
  const insets = useSafeAreaInsets();
  const bottomNavigationOffset = tabBarHeight + Math.max(insets.bottom, spacing.sm);

  const scrollRef = useRef<ScrollView>(null);
  const [detailY, setDetailY] = useState(0);
  const [data, setData] = useState<ProviderDetailData | null>(null);
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(requestedServiceId ?? null);
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<UserMessage | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [requestSheetVisible, setRequestSheetVisible] = useState(false);
  const [requestedServiceUnavailable, setRequestedServiceUnavailable] = useState(false);

  useEffect(() => {
    if (!providerId) {
      setErrorMessage({ key: 'serviceDetail.provider.missingId' });
      setStatus('error');
      return undefined;
    }

    const controller = new AbortController();
    setStatus('loading');
    setErrorMessage(null);
    setRequestedServiceUnavailable(false);
    loadProviderDetail(providerId, controller.signal)
      .then((nextData) => {
        const selection = resolveServiceSelection(nextData, providerId, requestedServiceId);
        setData(nextData);
        setSelectedServiceId(selection);
        setStatus('success');
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === 'AbortError') return;
        const unavailable = error instanceof RequestedServiceUnavailableError;
        setRequestedServiceUnavailable(unavailable);
        setErrorMessage(
          unavailable ? { key: 'serviceDetail.provider.requestedServiceUnavailable' }
            : error instanceof ApiError ? { error } : { key: 'serviceDetail.provider.loadFailed' },
        );
        setStatus('error');
      });
    return () => controller.abort();
  }, [providerId, requestedServiceId, retryCount]);

  const selectedService = data?.services.find((service) => service.id === selectedServiceId) ?? null;
  useEffect(() => {
    if (requestQuote && status === 'success' && selectedService) {
      setRequestSheetVisible(true);
    }
  }, [requestQuote, selectedService, status]);
  const categoryById = useMemo(
    () => new Map(data?.categories.map((category) => [category.id, category]) ?? []),
    [data?.categories],
  );
  const categoryName = (categoryId: string) => {
    const category = categoryById.get(categoryId);
    return category ? categoryLabel(category.name, category.slug) : t('serviceDetail.provider.serviceFallback');
  };
  const provider = data?.provider;
  const avatarUrl = resolvePublicMediaUrl(provider?.profileImageUrl ?? null);
  const areaLabels = data?.serviceAreas.map((area) => {
    const place = area.location;
    const label = place ? [place.district, place.city].filter(Boolean).join(', ') : t('search.location.serviceArea');
    return t('serviceDetail.provider.areaRadius', { label, radius: formatNumber(area.radiusKm) });
  }) ?? [];
  const availableWindows = data?.availability.filter((item) => item.isAvailable) ?? [];
  const scheduleTimezone = availabilityTimezone(data?.availability ?? []);

  const selectService = (serviceId: string) => {
    setSelectedServiceId(serviceId);
    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ y: Math.max(0, detailY - spacing.md), animated: true });
    });
  };
  const goBack = () => {
    if (fromAssistant) {
      router.replace({
        pathname: '/(tabs)/assistant',
        params: assistantConversationId ? { conversationId: assistantConversationId } : {},
      });
      return;
    }
    if (fromSearchResults) {
      let params: Record<string, string> = {};
      try {
        const parsed: unknown = JSON.parse(searchReturnParams ?? '{}');
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          params = Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
        }
      } catch {
        params = {};
      }
      router.replace({ pathname: '/(tabs)/search-results', params });
      return;
    }
    router.back();
  };

  if (status === 'loading') {
    return (
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.centerState}>
          <ActivityIndicator color={colors.primary} size="large" />
          <Text style={styles.stateTitle}>{t('serviceDetail.provider.loading')}</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (status === 'error' || !data || !provider) {
    return (
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.errorHeader}>
          <Pressable accessibilityLabel={t('serviceDetail.provider.goBack')} hitSlop={12} onPress={goBack}>
            <MaterialIcons color={colors.text} name="arrow-back" size={26} />
          </Pressable>
        </View>
        <View style={styles.centerState}>
          <MaterialIcons color={colors.error} name="error-outline" size={42} />
          <Text style={styles.stateTitle}>{t(requestedServiceUnavailable ? 'serviceDetail.provider.requestedServiceUnavailableTitle' : 'serviceDetail.provider.unavailable')}</Text>
          <Text style={styles.stateCopy}>{errorMessage ? userMessageText(errorMessage) : ''}</Text>
          {providerId ? (
            <Pressable onPress={() => setRetryCount((count) => count + 1)} style={styles.retryButton}>
              <Text style={styles.retryText}>{t('search.states.retry')}</Text>
            </Pressable>
          ) : null}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={{ paddingBottom: bottomNavigationOffset + 118 }}
        showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <View style={styles.heroPatternOne} />
          <View style={styles.heroPatternTwo} />
          <Pressable
            accessibilityLabel={t('search.comparison.backToSearchResults')}
            hitSlop={10}
            onPress={goBack}
            style={styles.backButton}>
            <MaterialIcons color={colors.text} name="arrow-back" size={25} />
          </Pressable>
        </View>

        <View style={styles.profileSection}>
          <View style={styles.avatarShell}>
            {avatarUrl ? (
              <Image
                accessibilityLabel={t('serviceDetail.provider.profileImage', { name: provider.businessName })}
                contentFit="cover"
                source={avatarUrl}
                style={styles.avatarImage}
                transition={180}
              />
            ) : (
              <Text style={styles.avatarText}>{initialsText(provider.businessName)}</Text>
            )}
          </View>
          <Text style={styles.providerName}>{provider.businessName}</Text>
          <View style={styles.providerMeta}>
            <View style={styles.metaItem}>
              <MaterialIcons color={colors.accent} name="star" size={18} />
              <Text style={styles.metaText}>
                {provider.ratingCount > 0 && provider.ratingAverage !== null
                  ? formatRating(provider.ratingAverage)
                  : t('serviceDetail.provider.noReviews')}
              </Text>
            </View>
            {provider.verificationStatus === 'verified' ? (
              <View style={styles.metaItem}>
                <MaterialIcons color={colors.primary} name="verified" size={18} />
                <Text style={styles.verifiedText}>{t('serviceDetail.summary.verified')}</Text>
              </View>
            ) : null}
          </View>
          {areaLabels.length ? (
            <View style={styles.locationRow}>
              <MaterialIcons color={colors.muted} name="location-on" size={18} />
              <Text numberOfLines={2} style={styles.locationText}>{areaLabels.join('  •  ')}</Text>
            </View>
          ) : null}

          <View style={styles.statsRow}>
            <View style={styles.statCard}>
              <Text style={styles.statValue}>{provider.experienceYears}</Text>
              <Text style={styles.statLabel}>{t('serviceDetail.provider.yearsExperience')}</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statValue}>{data.services.length}</Text>
              <Text style={styles.statLabel}>{t('serviceDetail.provider.activeServices')}</Text>
            </View>
          </View>
        </View>

        {data.unavailableSections.length ? (
          <View style={styles.partialWarning}>
            <MaterialIcons color={colors.accent} name="cloud-off" size={19} />
            <Text style={styles.partialWarningText}>
              {t('serviceDetail.provider.partialLoad', {
                sections: data.unavailableSections
                  .map((section) => t(`serviceDetail.provider.sections.${section}`, { defaultValue: section }))
                  .join(', '),
              })}
            </Text>
          </View>
        ) : null}

        <View style={styles.section}>
          <SectionHeading title={t('serviceDetail.provider.about')} />
          {provider.profileDescription ? (
            <Text style={styles.bodyCopy}>{provider.profileDescription}</Text>
          ) : (
            <EmptySection>{t('serviceDetail.provider.noDescription')}</EmptySection>
          )}
        </View>

        <View style={styles.section}>
          <SectionHeading detail={t('serviceDetail.provider.servicesHint')} title={t('serviceDetail.provider.services')} />
          {data.services.length ? (
            <View style={styles.serviceList}>
              {data.services.map((service) => (
                <ServiceCard
                  category={categoryName(service.categoryId)}
                  key={service.id}
                  onPress={() => selectService(service.id)}
                  selected={service.id === selectedServiceId}
                  service={service}
                />
              ))}
            </View>
          ) : (
            <EmptySection>{t('serviceDetail.provider.noServices')}</EmptySection>
          )}
        </View>

        <View onLayout={(event) => setDetailY(event.nativeEvent.layout.y)} style={styles.section}>
          <SectionHeading title={t('serviceDetail.summary.selectedService')} />
          {selectedService ? (
            <View style={styles.detailCard}>
              <View style={styles.detailTopRow}>
                <View style={styles.detailHeading}>
                  <Text style={styles.detailCategory}>
                    {categoryName(selectedService.categoryId).toLocaleUpperCase(formatLocale())}
                  </Text>
                  <Text style={styles.detailTitle}>{selectedService.title}</Text>
                </View>
                <Text style={styles.detailPrice}>
                  {formatMoney(selectedService.priceMinor, selectedService.currency)}
                </Text>
              </View>
              <Text style={styles.bodyCopy}>{selectedService.description}</Text>
              {selectedService.skills.length ? (
                <View style={styles.skillList}>
                  {selectedService.skills.map((skill) => (
                    <View key={skill} style={styles.skillChip}>
                      <Text style={styles.skillText}>{skill}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
              {availableWindows.length ? (
                <View style={styles.inlineInfo}>
                  <MaterialIcons color={colors.primary} name="schedule" size={19} />
                  <Text style={styles.inlineInfoText}>
                    {availableWindows.slice(0, 3).map((window) => (
                      `${weekdayName(window.dayOfWeek)} ${displayTime(window.startTime)}–${displayTime(window.endTime)}`
                    )).join('  •  ')} · {scheduleTimezone}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : (
            <EmptySection>{t('serviceDetail.provider.selectServiceHint')}</EmptySection>
          )}
        </View>

        <View style={styles.section}>
          <ProviderRatings key={provider.id} providerId={provider.id} verificationStatus={provider.verificationStatus} />
          <SectionHeading title={t('serviceDetail.provider.customerReviews')} />
          {data.reviews.length ? data.reviews.map((review) => (
            <View key={review.id} style={styles.reviewCard}>
              <View style={styles.reviewTopRow}>
                <View style={styles.stars}>
                  {Array.from({ length: 5 }, (_, index) => (
                    <MaterialIcons
                      color={index < review.overallRating ? colors.accent : colors.border}
                      key={index}
                      name="star"
                      size={17}
                    />
                  ))}
                </View>
                <Text style={styles.reviewDate}>{formatDate(review.createdAt)}</Text>
              </View>
              <Text style={styles.reviewText}>{review.reviewText || t('serviceDetail.provider.ratingOnly')}</Text>
            </View>
          )) : (
            <EmptySection>{t('serviceDetail.provider.noCustomerReviews')}</EmptySection>
          )}
        </View>
      </ScrollView>

      <View style={[styles.ctaBar, { bottom: bottomNavigationOffset }]}>
        <View style={styles.ctaSummary}>
          <Text style={styles.ctaLabel}>
            {selectedService ? t('serviceDetail.summary.selectedService') : t('serviceDetail.provider.chooseService')}
          </Text>
          <Text numberOfLines={1} style={styles.ctaService}>
            {selectedService?.title ?? t('serviceDetail.provider.noServiceSelected')}
          </Text>
        </View>
        <Pressable
          accessibilityLabel={t('serviceDetail.provider.messageProvider')}
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/messages', params: { providerId: provider.id } })}
          style={({ pressed }) => [
            styles.ctaButton,
            { width: 48, paddingHorizontal: 0, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.primary },
            pressed && { opacity: 0.7 },
          ]}>
          <MaterialIcons color={colors.primary} name="chat-bubble-outline" size={20} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={!selectedService}
          onPress={() => {
            if (!selectedService) return;
            setRequestSheetVisible(true);
          }}
          style={({ pressed }) => [
            styles.ctaButton,
            !selectedService && styles.ctaButtonDisabled,
            pressed && selectedService && styles.ctaButtonPressed,
          ]}>
          <Text style={styles.ctaButtonText}>{t('serviceDetail.provider.createRequest')}</Text>
          <MaterialIcons color={colors.white} name="arrow-forward" size={20} />
        </Pressable>
      </View>

      {selectedService ? (
        <CreateServiceRequestSheet
          categoryName={categoryName(selectedService.categoryId)}
          serviceAreas={data.serviceAreas}
          onClose={() => setRequestSheetVisible(false)}
          onCreated={(request) => {
            setRequestSheetVisible(false);
            router.push({
              pathname: '/request-detail',
              params: { created: '1', requestId: request.id },
            });
          }}
          provider={provider}
          service={selectedService}
          visible={requestSheetVisible}
        />
      ) : null}
    </SafeAreaView>
  );
}
