import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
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

import { marketplaceApi } from '@/src/api/marketplace';
import { serviceRequestsApi } from '@/src/api/serviceRequests';
import { supportApi } from '@/src/api/support';
import { ProviderExistingQuoteCard } from '@/src/components/provider/ProviderExistingQuoteCard';
import { categoryLabel, failureMessage } from '@/src/components/provider/providerLabels';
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
import {
  messageForError,
  TranslatableError,
  userMessageText,
  type UserMessage,
} from '@/src/utils/errors';
import { declineNoteText } from '@/src/utils/requestLabels';

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default function ProviderRequestDetailScreen() {
  const { t } = useTranslation();
  const tabBarHeight = useBottomTabBarHeight();
  const { conversations, refreshConversations } = useSupport();
  const params = useLocalSearchParams<{
    requestId?: string | string[];
    fromNotifications?: string | string[];
    notificationsReturnTo?: string | string[];
    notificationsReturnTab?: string | string[];
  }>();
  const requestId = firstValue(params.requestId);
  const fromNotifications = firstValue(params.fromNotifications) === '1';
  const notificationsReturnTo = firstValue(params.notificationsReturnTo);
  const notificationsReturnTab = firstValue(params.notificationsReturnTab);
  const goBackToRequests = () => {
    if (fromNotifications) {
      router.replace({
        pathname: '/(provider)/notifications',
        params: {
          ...(notificationsReturnTo ? { returnTo: notificationsReturnTo } : {}),
          ...(notificationsReturnTab ? { returnTab: notificationsReturnTab } : {}),
        },
      });
      return;
    }
    router.replace({ pathname: '/(provider)/jobs', params: { tab: 'requests' } });
  };
  const [request, setRequest] = useState<ServiceRequest | null>(null);
  const [category, setCategory] = useState<Category | null>(null);
  const [location, setLocation] = useState<Location | null>(null);
  const [screenStatus, setScreenStatus] =
    useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<UserMessage | null>(null);
  const [successKey, setSuccessKey] = useState('');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [responseAction, setResponseAction] = useState<'information' | 'decline' | null>(null);
  const [informationMessage, setInformationMessage] = useState('');
  const [declineNote, setDeclineNote] = useState('');
  const [responseBusy, setResponseBusy] = useState(false);
  const [responseError, setResponseError] = useState<UserMessage | null>(null);
  const [createdConversationId, setCreatedConversationId] = useState<string | null>(null);
  const [conversationBusy, setConversationBusy] = useState(false);
  const [conversationError, setConversationError] = useState<unknown>(null);

  const load = useCallback(
    async (signal?: AbortSignal, showLoading = true) => {
      if (!requestId) {
        setErrorMessage({ key: 'providerWorkspace.requestDetail.missingId' });
        setScreenStatus('error');
        return false;
      }

      if (showLoading) setScreenStatus('loading');
      setErrorMessage(null);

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
        setErrorMessage(failureMessage(error, 'providerWorkspace.requestDetail.loadFailed'));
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
    if (refreshed) setSuccessKey('requests.providerDetail.quoteSubmitted');
  }, [load]);

  const quoteWithdrawn = useCallback(
    async (withdrawnQuote: Quote) => {
      setQuote(withdrawnQuote);
      const refreshed = await load(undefined, false);
      if (refreshed) setSuccessKey('requests.providerDetail.quoteWithdrawn');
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
    setResponseError(null);
    try {
      const result = await serviceRequestsApi.requestInformation(request.id, message);
      setRequest(result.serviceRequest);
      setCreatedConversationId(result.conversation.id);
      setInformationMessage('');
      setResponseAction(null);
      void refreshConversations().catch(() => { /* The returned conversation is already usable locally. */ });
    } catch (error) {
      setResponseError(failureMessage(error, 'providerWorkspace.requestDetail.informationFailed'));
    } finally {
      setResponseBusy(false);
    }
  };

  const declineRequest = async () => {
    if (!request || responseBusy) return;
    setResponseBusy(true);
    setResponseError(null);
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
      setResponseError(failureMessage(error, 'providerWorkspace.requestDetail.declineFailed'));
    } finally {
      setResponseBusy(false);
    }
  };

  const openLinkedConversation = async () => {
    if (!request || conversationBusy) return;
    setConversationBusy(true);
    setConversationError(null);
    try {
      const knownId = createdConversationId ?? linkedConversation?.id;
      const conversationId = knownId ?? (await supportApi.allConversations())
        .find((item) => item.serviceRequestId === request.id)?.id;
      if (!conversationId) throw new TranslatableError('providerWorkspace.requestDetail.noConversation');
      router.push({ pathname: '/(provider)/messages', params: { conversationId } });
    } catch (error) {
      setConversationError(error);
    } finally {
      setConversationBusy(false);
    }
  };

  const reference = useMemo(
    () => (request ? `#${request.id.slice(0, 8).toUpperCase()}` : ''),
    [request],
  );

  const categoryName = category ? categoryLabel(category.name, category.slug) : undefined;

  if (screenStatus === 'loading') {
    return (
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.stateContainer}>
          <ActivityIndicator color={colors.primary} size="large" />
          <Text style={styles.stateTitle}>{t('providerWorkspace.requestDetail.loading')}</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (screenStatus === 'error' || !request) {
    return (
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.errorHeader}>
          <Pressable
            accessibilityLabel={t('providerWorkspace.requestDetail.back')}
            accessibilityRole="button"
            hitSlop={12}
            onPress={goBackToRequests}
            style={styles.backButton}>
            <MaterialIcons color={colors.text} name="arrow-back" size={25} />
          </Pressable>
        </View>
        <View style={styles.stateContainer}>
          <MaterialIcons color={colors.error} name="error-outline" size={44} />
          <Text style={styles.stateTitle}>{t('requests.shared.requestUnavailable')}</Text>
          <Text style={styles.stateCopy}>{errorMessage ? userMessageText(errorMessage) : ''}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void load()}
            style={styles.retryButton}>
            <Text style={styles.retryButtonText}>{t('requests.shared.tryAgain')}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <View style={styles.header}>
        <Pressable
          accessibilityLabel={t('providerWorkspace.requestDetail.back')}
          accessibilityRole="button"
          hitSlop={12}
          onPress={goBackToRequests}
          style={styles.backButton}>
          <MaterialIcons color={colors.text} name="arrow-back" size={25} />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={styles.headerTitle}>{t('requests.shared.requestDetails')}</Text>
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
        {successKey ? (
          <Text style={styles.successBanner}>{t(successKey)}</Text>
        ) : null}
        <RequestSummaryCard categoryName={categoryName} request={request} />
        <RequestOverviewSection categoryName={categoryName} request={request} />
        <RequestScheduleLocationSection location={location} request={request} />

        {request.providerResponseStatus !== 'pending' || (request.status === 'open' && !quote) ? <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t('providerWorkspace.requestDetail.responseTitle')}</Text>
          <View style={styles.card}>
            {request.providerResponseStatus === 'needs_information' ? (
              <><Text style={styles.cardTitle}>{t('requests.providerDetail.informationSummaryTitle')}</Text><Text style={styles.cardCopy}>{t('requests.providerDetail.informationSummaryBody')}</Text></>
            ) : request.providerResponseStatus === 'declined' ? (
              <><Text style={styles.cardTitle}>{t('requests.providerDetail.declinedSummaryTitle')}</Text><Text style={styles.cardCopy}>{declineNoteText(request) || t('requests.providerDetail.declinedSummaryDefault')}</Text></>
            ) : (
              <Text style={styles.cardCopy}>{t('providerWorkspace.requestDetail.responseIntro')}</Text>
            )}
            {request.status === 'open' && request.providerResponseStatus !== 'declined' && !quote ? (
              <>
                {responseAction === null ? <View style={styles.quoteActions}>{request.providerResponseStatus !== 'needs_information' ? <Pressable accessibilityRole="button" onPress={() => { setResponseAction('information'); setResponseError(null); }} style={styles.viewProviderButton}><Text style={styles.viewProviderButtonText}>{t('requests.providerDetail.requestInformation')}</Text></Pressable> : null}<Pressable accessibilityRole="button" onPress={() => { setResponseAction('decline'); setResponseError(null); }} style={styles.rejectQuoteButton}><Text style={styles.rejectQuoteButtonText}>{t('requests.providerDetail.declineRequest')}</Text></Pressable></View> : null}
                {responseAction === 'information' ? <><TextInput maxLength={5000} multiline onChangeText={setInformationMessage} placeholder={t('requests.providerDetail.informationQuestion')} placeholderTextColor={colors.muted} style={supportStyles.responseInput} value={informationMessage} />{responseError ? <Text style={styles.bookingErrorText}>{userMessageText(responseError)}</Text> : null}<View style={supportStyles.actionRow}><Pressable accessibilityRole="button" disabled={responseBusy} onPress={() => { setResponseAction(null); setResponseError(null); }} style={supportStyles.secondaryAction}><Text style={supportStyles.secondaryActionText}>{t('requests.providerDetail.cancel')}</Text></Pressable><Pressable accessibilityRole="button" disabled={responseBusy || !informationMessage.trim()} onPress={() => void requestInformation()} style={supportStyles.primaryAction}>{responseBusy ? <ActivityIndicator color={colors.white} size="small" /> : <Text style={supportStyles.primaryActionText}>{t('requests.providerDetail.sendRequest')}</Text>}</Pressable></View></> : null}
                {responseAction === 'decline' ? <><Text style={styles.sectionHint}>{t('requests.providerDetail.declineWarning')}</Text><TextInput maxLength={1000} multiline onChangeText={setDeclineNote} placeholder={t('providerWorkspace.requestDetail.reasonPlaceholder')} placeholderTextColor={colors.muted} style={supportStyles.responseInput} value={declineNote} />{responseError ? <Text style={styles.bookingErrorText}>{userMessageText(responseError)}</Text> : null}<View style={supportStyles.actionRow}><Pressable accessibilityRole="button" disabled={responseBusy} onPress={() => { setResponseAction(null); setResponseError(null); }} style={supportStyles.secondaryAction}><Text style={supportStyles.secondaryActionText}>{t('requests.providerDetail.cancel')}</Text></Pressable><Pressable accessibilityRole="button" disabled={responseBusy} onPress={() => void declineRequest()} style={styles.rejectQuoteButton}>{responseBusy ? <ActivityIndicator color={colors.error} size="small" /> : <Text style={styles.rejectQuoteButtonText}>{t('requests.providerDetail.declineRequest')}</Text>}</Pressable></View></> : null}
              </>
            ) : null}
          </View>
        </View> : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t('providerWorkspace.requestDetail.conversationTitle')}</Text>
          <Pressable
            accessibilityRole="button"
            disabled={conversationBusy}
            onPress={() => void openLinkedConversation()}
            style={styles.viewProviderButton}>
            <Text style={styles.viewProviderButtonText}>{conversationBusy
                ? t('providerWorkspace.requestDetail.opening')
                : conversationError
                  ? t('requests.shared.tryAgain')
                  : t('providerWorkspace.requestDetail.openConversation')}</Text>
          </Pressable>
          {conversationError ? <Text style={styles.bookingErrorText}>{messageForError(conversationError)}</Text> : null}
        </View>

        {quote ? (
          <ProviderExistingQuoteCard onWithdrawn={quoteWithdrawn} quote={quote} />
        ) : ['open', 'matched', 'quoted'].includes(request.status) ? (
          <ProviderQuoteForm onSubmitted={quoteSubmitted} request={request} />
        ) : (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('providerWorkspace.requestDetail.quoteTitle')}</Text>
            <View style={styles.emptyCard}>
              <MaterialIcons color={colors.muted} name="block" size={31} />
              <Text style={styles.emptyTitle}>{t('requests.providerDetail.quotesClosed')}</Text>
              <Text style={styles.emptyText}>{t('requests.providerDetail.quotesClosedBody')}</Text>
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
