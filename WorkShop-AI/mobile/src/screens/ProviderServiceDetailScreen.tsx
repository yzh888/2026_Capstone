import { ProviderRatings } from '@/src/components/ratings/Ratings';
import { providerServiceDetailStyles as styles } from '@/src/styles';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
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
import { availabilityTimezone } from '@/src/utils/timezone';

const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function formatPrice(amountMinor: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amountMinor / 100);
  } catch {
    return `${currency} ${(amountMinor / 100).toFixed(2)}`;
  }
}

function initials(value: string) {
  return value
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

function displayTime(value: string) {
  return value.slice(0, 5);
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
  return (
    <Pressable
      accessibilityLabel={`Select ${service.title}`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.serviceCard,
        selected && styles.serviceCardSelected,
        pressed && styles.pressed,
      ]}>
      <View style={[styles.serviceMark, selected && styles.serviceMarkSelected]}>
        <Text style={[styles.serviceMarkText, selected && styles.serviceMarkTextSelected]}>
          {initials(category)}
        </Text>
      </View>
      <View style={styles.serviceCardBody}>
        <Text numberOfLines={1} style={styles.serviceCategory}>{category}</Text>
        <Text numberOfLines={2} style={styles.serviceName}>{service.title}</Text>
        <Text style={styles.servicePrice}>{formatPrice(service.priceMinor, service.currency)}</Text>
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
  const rawParams = useLocalSearchParams<{
    providerId?: string | string[];
    serviceId?: string | string[];
    requestQuote?: string | string[];
  }>();
  const providerId = firstValue(rawParams.providerId);
  const requestedServiceId = firstValue(rawParams.serviceId);
  const requestQuote = firstValue(rawParams.requestQuote) === '1';
  const tabBarHeight = useBottomTabBarHeight();
  const insets = useSafeAreaInsets();
  const bottomNavigationOffset = tabBarHeight + Math.max(insets.bottom, spacing.sm);

  const scrollRef = useRef<ScrollView>(null);
  const [detailY, setDetailY] = useState(0);
  const [data, setData] = useState<ProviderDetailData | null>(null);
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(requestedServiceId ?? null);
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [retryCount, setRetryCount] = useState(0);
  const [requestSheetVisible, setRequestSheetVisible] = useState(false);

  useEffect(() => {
    if (!providerId) {
      setErrorMessage('The provider ID is missing. Return to search and try again.');
      setStatus('error');
      return undefined;
    }

    const controller = new AbortController();
    setStatus('loading');
    setErrorMessage('');
    loadProviderDetail(providerId, controller.signal)
      .then((nextData) => {
        setData(nextData);
        const requestedExists = nextData.services.some((service) => service.id === requestedServiceId);
        setSelectedServiceId(requestedExists ? requestedServiceId! : (nextData.services[0]?.id ?? null));
        setStatus('success');
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === 'AbortError') return;
        setErrorMessage(
          error instanceof ApiError ? error.message : 'Unable to load this provider. Try again.',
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
    () => new Map(data?.categories.map((category) => [category.id, category.name]) ?? []),
    [data?.categories],
  );
  const provider = data?.provider;
  const avatarUrl = resolvePublicMediaUrl(provider?.profileImageUrl ?? null);
  const areaLabels = data?.serviceAreas.map((area) => {
    const place = area.location;
    const label = place ? [place.district, place.city].filter(Boolean).join(', ') : 'Service area';
    return `${label} · ${area.radiusKm} km radius`;
  }) ?? [];
  const availableWindows = data?.availability.filter((item) => item.isAvailable) ?? [];
  const scheduleTimezone = availabilityTimezone(data?.availability ?? []);

  const selectService = (serviceId: string) => {
    setSelectedServiceId(serviceId);
    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ y: Math.max(0, detailY - spacing.md), animated: true });
    });
  };

  if (status === 'loading') {
    return (
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.centerState}>
          <ActivityIndicator color={colors.primary} size="large" />
          <Text style={styles.stateTitle}>Loading provider details…</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (status === 'error' || !data || !provider) {
    return (
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.errorHeader}>
          <Pressable accessibilityLabel="Go back" hitSlop={12} onPress={() => router.back()}>
            <MaterialIcons color={colors.text} name="arrow-back" size={26} />
          </Pressable>
        </View>
        <View style={styles.centerState}>
          <MaterialIcons color={colors.error} name="error-outline" size={42} />
          <Text style={styles.stateTitle}>Provider unavailable</Text>
          <Text style={styles.stateCopy}>{errorMessage}</Text>
          {providerId ? (
            <Pressable onPress={() => setRetryCount((count) => count + 1)} style={styles.retryButton}>
              <Text style={styles.retryText}>Retry</Text>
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
            accessibilityLabel="Back to search results"
            hitSlop={10}
            onPress={() => router.back()}
            style={styles.backButton}>
            <MaterialIcons color={colors.text} name="arrow-back" size={25} />
          </Pressable>
        </View>

        <View style={styles.profileSection}>
          <View style={styles.avatarShell}>
            {avatarUrl ? (
              <Image
                accessibilityLabel={`${provider.businessName} profile image`}
                contentFit="cover"
                source={avatarUrl}
                style={styles.avatarImage}
                transition={180}
              />
            ) : (
              <Text style={styles.avatarText}>{initials(provider.businessName)}</Text>
            )}
          </View>
          <Text style={styles.providerName}>{provider.businessName}</Text>
          <View style={styles.providerMeta}>
            <View style={styles.metaItem}>
              <MaterialIcons color={colors.accent} name="star" size={18} />
              <Text style={styles.metaText}>
                {provider.ratingCount > 0 && provider.ratingAverage !== null
                  ? provider.ratingAverage.toFixed(1)
                  : 'No reviews yet'}
              </Text>
            </View>
            {provider.verificationStatus === 'verified' ? (
              <View style={styles.metaItem}>
                <MaterialIcons color={colors.primary} name="verified" size={18} />
                <Text style={styles.verifiedText}>Verified</Text>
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
              <Text style={styles.statLabel}>Years experience</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statValue}>{data.services.length}</Text>
              <Text style={styles.statLabel}>Active services</Text>
            </View>
          </View>
        </View>

        {data.unavailableSections.length ? (
          <View style={styles.partialWarning}>
            <MaterialIcons color={colors.accent} name="cloud-off" size={19} />
            <Text style={styles.partialWarningText}>
              Some details could not load: {data.unavailableSections.join(', ')}.
            </Text>
          </View>
        ) : null}

        <View style={styles.section}>
          <SectionHeading title="About" />
          {provider.profileDescription ? (
            <Text style={styles.bodyCopy}>{provider.profileDescription}</Text>
          ) : (
            <EmptySection>No provider description has been added.</EmptySection>
          )}
        </View>

        <View style={styles.section}>
          <SectionHeading detail="Choose a service to see full details" title="Services" />
          {data.services.length ? (
            <View style={styles.serviceList}>
              {data.services.map((service) => (
                <ServiceCard
                  category={categoryById.get(service.categoryId) ?? 'Service'}
                  key={service.id}
                  onPress={() => selectService(service.id)}
                  selected={service.id === selectedServiceId}
                  service={service}
                />
              ))}
            </View>
          ) : (
            <EmptySection>No active services are available from this provider.</EmptySection>
          )}
        </View>

        <View onLayout={(event) => setDetailY(event.nativeEvent.layout.y)} style={styles.section}>
          <SectionHeading title="Selected service" />
          {selectedService ? (
            <View style={styles.detailCard}>
              <View style={styles.detailTopRow}>
                <View style={styles.detailHeading}>
                  <Text style={styles.detailCategory}>
                    {categoryById.get(selectedService.categoryId) ?? 'Service'}
                  </Text>
                  <Text style={styles.detailTitle}>{selectedService.title}</Text>
                </View>
                <Text style={styles.detailPrice}>
                  {formatPrice(selectedService.priceMinor, selectedService.currency)}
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
                      `${dayNames[window.dayOfWeek]} ${displayTime(window.startTime)}–${displayTime(window.endTime)}`
                    )).join('  •  ')} · {scheduleTimezone}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : (
            <EmptySection>Select an available service to view its details.</EmptySection>
          )}
        </View>

        <View style={styles.section}>
          <ProviderRatings key={provider.id} providerId={provider.id} verificationStatus={provider.verificationStatus} />
          <SectionHeading title="Customer reviews" />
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
                <Text style={styles.reviewDate}>{new Date(review.createdAt).toLocaleDateString()}</Text>
              </View>
              <Text style={styles.reviewText}>{review.reviewText || 'Rating submitted without a written review.'}</Text>
            </View>
          )) : (
            <EmptySection>No customer reviews are available yet.</EmptySection>
          )}
        </View>
      </ScrollView>

      <View style={[styles.ctaBar, { bottom: bottomNavigationOffset }]}>
        <View style={styles.ctaSummary}>
          <Text style={styles.ctaLabel}>{selectedService ? 'Selected service' : 'Choose a service'}</Text>
          <Text numberOfLines={1} style={styles.ctaService}>{selectedService?.title ?? 'No service selected'}</Text>
        </View>
        <Pressable
          accessibilityLabel="Message provider"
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
          <Text style={styles.ctaButtonText}>Create request</Text>
          <MaterialIcons color={colors.white} name="arrow-forward" size={20} />
        </Pressable>
      </View>

      {selectedService ? (
        <CreateServiceRequestSheet
          categoryName={categoryById.get(selectedService.categoryId) ?? 'Service'}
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
