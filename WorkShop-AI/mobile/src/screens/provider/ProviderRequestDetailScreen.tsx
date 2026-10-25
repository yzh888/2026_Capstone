import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiError } from '@/src/api/client';
import { marketplaceApi } from '@/src/api/marketplace';
import { serviceRequestsApi } from '@/src/api/serviceRequests';
import { supportApi } from '@/src/api/support';
import { ProviderExistingQuoteCard } from '@/src/components/provider/ProviderExistingQuoteCard';
import { ProviderQuoteForm } from '@/src/components/provider/ProviderQuoteForm';
import {
  RequestOverviewSection,
  RequestScheduleLocationSection,
  RequestSummaryCard,
} from '@/src/components/requests/RequestDetailsSections';
import { useSupport } from '@/src/context/SupportContext';
import { customerRequestDetailStyles as styles, supportStyles } from '@/src/styles';
import { colors, spacing } from '@/src/theme';
import type { Category } from '@/src/types/search';
import type { Location, Quote, ServiceRequest } from '@/src/types/serviceRequests';

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function goBackToRequests() {
  router.replace({
    pathname: '/(provider)/jobs',
    params: { tab: 'requests' },
  });
}

export default function ProviderRequestDetailScreen() {
  const tabBarHeight = useBottomTabBarHeight();
  const { conversations, refreshConversations } = useSupport();
  const params = useLocalSearchParams<{ requestId?: string | string[] }>();
  const requestId = firstValue(params.requestId);
  const [request, setRequest] = useState<ServiceRequest | null>(null);
  const [category, setCategory] = useState<Category | null>(null);
  const [location, setLocation] = useState<Location | null>(null);
  const [screenStatus, setScreenStatus] =
    useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [responseAction, setResponseAction] = useState<'information' | 'decline' | null>(null);
  const [informationMessage, setInformationMessage] = useState('');
  const [declineNote, setDeclineNote] = useState('');
  const [responseBusy, setResponseBusy] = useState(false);
  const [responseError, setResponseError] = useState('');
  const [createdConversationId, setCreatedConversationId] = useState<string | null>(null);
  const [conversationBusy, setConversationBusy] = useState(false);
  const [conversationError, setConversationError] = useState('');

  const load = useCallback(
    async (signal?: AbortSignal, showLoading = true) => {
      if (!requestId) {
        setErrorMessage('The request ID is missing.');
        setScreenStatus('error');
        return false;
      }

      if (showLoading) setScreenStatus('loading');
      setErrorMessage('');

      try {
        const [requestResponse, categoryResponse, locationResponse, quoteResponse] =
          await Promise.all([
            serviceRequestsApi.get(requestId, signal),
            marketplaceApi.categories(signal),
            marketplaceApi.locations(signal),
            serviceRequestsApi.listQuotes(requestId, { page: 1, limit: 1, signal }),
          ]);
        const nextRequest = requestResponse.serviceRequest;

        setRequest(nextRequest);
        setCategory(
          categoryResponse.categories.find((item) => item.id === nextRequest.categoryId) ?? null,
        );
        setLocation(
          locationResponse.locations.find((item) => item.id === nextRequest.locationId) ?? null,
        );
        setQuote(quoteResponse.quotes[0] ?? null);
        setScreenStatus('ready');
        return true;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return false;
        setErrorMessage(
          error instanceof ApiError
            ? error.message
            : 'Unable to load this assigned request.',
        );
        setScreenStatus('error');
        return false;
      }
    },
    [requestId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load(undefined, false);
    setRefreshing(false);
  }, [load]);

  const quoteSubmitted = useCallback(async () => {
    const refreshed = await load(undefined, false);
    if (refreshed) setSuccessMessage('Quote submitted successfully.');
  }, [load]);

  const quoteWithdrawn = useCallback(
    async (withdrawnQuote: Quote) => {
      setQuote(withdrawnQuote);
      const refreshed = await load(undefined, false);
      if (refreshed) setSuccessMessage('Quote withdrawn successfully.');
    },
    [load],
  );

  const linkedConversation = useMemo(
    () => conversations.find((item) => item.serviceRequestId === request?.id),
    [conversations, request?.id],
  );

  const requestInformation = async () => {
    const message = informationMessage.trim();
    if (!request || !message || responseBusy) return;
    setResponseBusy(true);
    setResponseError('');
    try {
      const result = await serviceRequestsApi.requestInformation(request.id, message);
      setRequest(result.serviceRequest);
      setCreatedConversationId(result.conversation.id);
      setInformationMessage('');
      setResponseAction(null);
      void refreshConversations().catch(() => { /* The returned conversation is already usable locally. */ });
    } catch (error) {
      setResponseError(error instanceof ApiError ? error.message : 'Unable to request more information.');
    } finally {
      setResponseBusy(false);
    }
  };

  const declineRequest = async () => {
    if (!request || responseBusy) return;
    setResponseBusy(true);
    setResponseError('');
    try {
      const note = declineNote.trim();
      const result = await serviceRequestsApi.updateProviderResponse(request.id, {
        status: 'declined',
        ...(note ? { note } : {}),
      });
      setRequest(result.serviceRequest);
      setDeclineNote('');
      setResponseAction(null);
    } catch (error) {
      setResponseError(error instanceof ApiError ? error.message : 'Unable to decline this request.');
    } finally {
      setResponseBusy(false);
    }
  };

  const openLinkedConversation = async () => {
    if (!request || conversationBusy) return;
    setConversationBusy(true);
    setConversationError('');
    try {
      const knownId = createdConversationId ?? linkedConversation?.id;
      const conversationId = knownId ?? (await supportApi.allConversations())
        .find((item) => item.serviceRequestId === request.id)?.id;
      if (!conversationId) throw new Error('No linked conversation is available yet.');
      router.push({ pathname: '/(provider)/messages', params: { conversationId } });
    } catch (error) {
      setConversationError(error instanceof Error ? error.message : 'Unable to open this conversation.');
    } finally {
      setConversationBusy(false);
    }
  };

  const reference = useMemo(
    () => (request ? `#${request.id.slice(0, 8).toUpperCase()}` : ''),
    [request],
  );

  if (screenStatus === 'loading') {
    return (
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.stateContainer}>
          <ActivityIndicator color={colors.primary} size="large" />
          <Text style={styles.stateTitle}>Loading request…</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (screenStatus === 'error' || !request) {
    return (
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.errorHeader}>
          <Pressable
            accessibilityLabel="Back to provider requests"
            accessibilityRole="button"
            hitSlop={12}
            onPress={goBackToRequests}
            style={styles.backButton}>
            <MaterialIcons color={colors.text} name="arrow-back" size={25} />
          </Pressable>
        </View>
        <View style={styles.stateContainer}>
          <MaterialIcons color={colors.error} name="error-outline" size={44} />
          <Text style={styles.stateTitle}>Request unavailable</Text>
          <Text style={styles.stateCopy}>{errorMessage}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void load()}
            style={styles.retryButton}>
            <Text style={styles.retryButtonText}>Try again</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <View style={styles.header}>
        <Pressable
          accessibilityLabel="Back to provider requests"
          accessibilityRole="button"
          hitSlop={12}
          onPress={goBackToRequests}
          style={styles.backButton}>
          <MaterialIcons color={colors.text} name="arrow-back" size={25} />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={styles.headerTitle}>Request details</Text>
          <Text style={styles.reference}>{reference}</Text>
        </View>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: tabBarHeight + spacing.xl },
        ]}
        refreshControl={
          <RefreshControl
            colors={[colors.primary]}
            onRefresh={refresh}
            refreshing={refreshing}
            tintColor={colors.primary}
          />
        }
        showsVerticalScrollIndicator={false}>
        {successMessage ? (
          <Text style={styles.successBanner}>{successMessage}</Text>
        ) : null}
        <RequestSummaryCard categoryName={category?.name} request={request} />
        <RequestOverviewSection categoryName={category?.name} request={request} />
        <RequestScheduleLocationSection location={location} request={request} />

        {request.providerResponseStatus !== 'pending' || (request.status === 'open' && !quote) ? <View style={styles.section}>
          <Text style={styles.sectionTitle}>Provider response</Text>
          <View style={styles.card}>
            {request.providerResponseStatus === 'needs_information' ? (
              <><Text style={styles.cardTitle}>Information requested</Text><Text style={styles.cardCopy}>Your question was sent in Messages. You can still quote when you have enough detail.</Text></>
            ) : request.providerResponseStatus === 'declined' ? (
              <><Text style={styles.cardTitle}>Request declined</Text><Text style={styles.cardCopy}>{request.providerResponseNote || 'You declined this request.'}</Text></>
            ) : (
              <Text style={styles.cardCopy}>Respond here if you need more detail or cannot take this request.</Text>
            )}
            {request.status === 'open' && request.providerResponseStatus !== 'declined' && !quote ? (
              <>
                {responseAction === null ? <View style={styles.quoteActions}>{request.providerResponseStatus !== 'needs_information' ? <Pressable accessibilityRole="button" onPress={() => { setResponseAction('information'); setResponseError(''); }} style={styles.viewProviderButton}><Text style={styles.viewProviderButtonText}>Request information</Text></Pressable> : null}<Pressable accessibilityRole="button" onPress={() => { setResponseAction('decline'); setResponseError(''); }} style={styles.rejectQuoteButton}><Text style={styles.rejectQuoteButtonText}>Decline request</Text></Pressable></View> : null}
                {responseAction === 'information' ? <><TextInput maxLength={5000} multiline onChangeText={setInformationMessage} placeholder="What information do you need?" placeholderTextColor={colors.muted} style={supportStyles.responseInput} value={informationMessage} />{responseError ? <Text style={styles.bookingErrorText}>{responseError}</Text> : null}<View style={supportStyles.actionRow}><Pressable accessibilityRole="button" disabled={responseBusy} onPress={() => { setResponseAction(null); setResponseError(''); }} style={supportStyles.secondaryAction}><Text style={supportStyles.secondaryActionText}>Cancel</Text></Pressable><Pressable accessibilityRole="button" disabled={responseBusy || !informationMessage.trim()} onPress={() => void requestInformation()} style={supportStyles.primaryAction}>{responseBusy ? <ActivityIndicator color={colors.white} size="small" /> : <Text style={supportStyles.primaryActionText}>Send request</Text>}</Pressable></View></> : null}
                {responseAction === 'decline' ? <><Text style={styles.sectionHint}>Declining closes this request and cannot be withdrawn.</Text><TextInput maxLength={1000} multiline onChangeText={setDeclineNote} placeholder="Reason (optional)" placeholderTextColor={colors.muted} style={supportStyles.responseInput} value={declineNote} />{responseError ? <Text style={styles.bookingErrorText}>{responseError}</Text> : null}<View style={supportStyles.actionRow}><Pressable accessibilityRole="button" disabled={responseBusy} onPress={() => { setResponseAction(null); setResponseError(''); }} style={supportStyles.secondaryAction}><Text style={supportStyles.secondaryActionText}>Cancel</Text></Pressable><Pressable accessibilityRole="button" disabled={responseBusy} onPress={() => void declineRequest()} style={styles.rejectQuoteButton}>{responseBusy ? <ActivityIndicator color={colors.error} size="small" /> : <Text style={styles.rejectQuoteButtonText}>Decline request</Text>}</Pressable></View></> : null}
              </>
            ) : null}
          </View>
        </View> : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Conversation</Text>
          <Pressable
            accessibilityRole="button"
            disabled={conversationBusy}
            onPress={() => void openLinkedConversation()}
            style={styles.viewProviderButton}>
            <Text style={styles.viewProviderButtonText}>{conversationBusy ? 'Opening…' : conversationError ? 'Try again' : 'Open linked conversation'}</Text>
          </Pressable>
          {conversationError ? <Text style={styles.bookingErrorText}>{conversationError}</Text> : null}
        </View>

        {quote ? (
          <ProviderExistingQuoteCard onWithdrawn={quoteWithdrawn} quote={quote} />
        ) : ['open', 'matched', 'quoted'].includes(request.status) ? (
          <ProviderQuoteForm onSubmitted={quoteSubmitted} request={request} />
        ) : (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Quote</Text>
            <View style={styles.emptyCard}>
              <MaterialIcons color={colors.muted} name="block" size={31} />
              <Text style={styles.emptyTitle}>Quotes are closed</Text>
              <Text style={styles.emptyText}>
                This request is no longer accepting quotes.
              </Text>
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
