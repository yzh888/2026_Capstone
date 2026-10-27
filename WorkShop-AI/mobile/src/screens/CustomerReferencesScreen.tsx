import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, Text, TextInput, View } from 'react-native';

import { serviceRequestsApi } from '@/src/api/serviceRequests';
import { marketplaceApi } from '@/src/api/marketplace';
import { supportStyles as styles } from '@/src/styles';
import { colors } from '@/src/theme';
import type { ReferenceRequest } from '@/src/types/serviceRequests';
import { formatDateTime } from '@/src/utils/format';
import { referenceStatusLabel } from '@/src/utils/requestLabels';

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default function CustomerReferencesScreen({ bottomContentInset = 0, header }: {
  bottomContentInset?: number; header: ReactElement;
}) {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ scope?: string | string[]; referenceId?: string | string[] }>();
  const [scope, setScope] = useState<'sent' | 'received'>(first(params.scope) === 'received' ? 'received' : 'sent');
  const [items, setItems] = useState<ReferenceRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(first(params.referenceId) ?? null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // A translation key, translated when shown.
  const [errorKey, setErrorKey] = useState('');
  const [providerNames, setProviderNames] = useState(new Map<string, string>());

  useEffect(() => { setScope(first(params.scope) === 'received' ? 'received' : 'sent'); }, [params.scope]);
  const load = useCallback(async () => {
    setLoading(true); setErrorKey('');
    try {
      const result = await serviceRequestsApi.listReferenceRequests(scope, 1, 100);
      setItems(result.referenceRequests);
      const ids = [...new Set(result.referenceRequests.map((item) => item.providerId))];
      const providers = await Promise.allSettled(ids.map((id) => marketplaceApi.provider(id)));
      setProviderNames(new Map(ids.flatMap((id, index) => providers[index].status === 'fulfilled'
        ? [[id, providers[index].value.provider.businessName] as const] : [])));
    } catch { setErrorKey('requests.references.loadFailed'); }
    finally { setLoading(false); }
  }, [scope]);
  useEffect(() => { void load(); }, [load]);

  const replace = (next: ReferenceRequest) => setItems((current) => current.map((item) => item.id === next.id ? next : item));
  const decide = async (item: ReferenceRequest, decision: 'accepted' | 'declined') => {
    if (busyId) return;
    setBusyId(item.id); setErrorKey('');
    try { replace((await serviceRequestsApi.decideReferenceRequest(item.id, decision)).referenceRequest); }
    catch { setErrorKey('requests.references.decisionFailed'); }
    finally { setBusyId(null); }
  };
  const respond = async (item: ReferenceRequest) => {
    const responseText = drafts[item.id]?.trim();
    if (!responseText || busyId) return;
    setBusyId(item.id); setErrorKey('');
    try {
      replace((await serviceRequestsApi.respondReferenceRequest(item.id, responseText)).referenceRequest);
      setDrafts((current) => ({ ...current, [item.id]: '' }));
    } catch { setErrorKey('requests.references.responseFailed'); }
    finally { setBusyId(null); }
  };

  return <FlatList
    contentContainerStyle={[styles.listContent, { paddingBottom: bottomContentInset + 24 }]}
    data={items}
    keyExtractor={(item) => item.id}
    ListHeaderComponent={<>{header}<View accessibilityLabel={t('requests.references.tabsLabel')} accessibilityRole="tablist" style={styles.tabs}>{(['sent', 'received'] as const).map((tab) => <Pressable accessibilityRole="tab" accessibilityState={{ selected: scope === tab }} key={tab} onPress={() => setScope(tab)} style={[styles.tab, scope === tab && styles.tabActive]}><Text style={[styles.tabText, scope === tab && styles.tabTextActive]}>{tab === 'sent' ? t('requests.references.sent') : t('requests.references.received')}</Text></Pressable>)}</View>{errorKey ? <Text style={styles.error}>{t(errorKey)}</Text> : null}</>}
    ListEmptyComponent={loading ? <View style={styles.center}><ActivityIndicator accessibilityLabel={t('requests.references.loading')} color={colors.primary} /></View> : <View style={styles.center}><MaterialIcons color={colors.primary} name="question-answer" size={46} /><Text style={styles.stateTitle}>{scope === 'sent' ? t('requests.references.emptySentTitle') : t('requests.references.emptyReceivedTitle')}</Text><Text style={styles.stateCopy}>{scope === 'sent' ? t('requests.references.emptySentBody') : t('requests.references.emptyReceivedBody')}</Text></View>}
    onRefresh={() => void load()}
    refreshing={loading}
    renderItem={({ item }) => {
      const expanded = expandedId === item.id;
      const busy = busyId === item.id;
      return <Pressable accessibilityHint={expanded ? t('requests.references.hideDetails') : t('requests.references.viewDetails')} accessibilityState={{ expanded }} onPress={() => setExpandedId(expanded ? null : item.id)} style={styles.card}>
        <View style={styles.avatar}><MaterialIcons color={colors.primary} name="question-answer" size={23} /></View>
        <View style={styles.grow}>
          <Text style={styles.cardTitle}>{providerNames.get(item.providerId) || (scope === 'sent' ? t('requests.references.sentKicker') : t('requests.references.receivedKicker'))} · {referenceStatusLabel(item.status)}</Text>
          <Text style={styles.cardCopy}>{item.requestMessage || t('requests.references.noQuestion')}</Text>
          <Text style={styles.time}>{formatDateTime(item.createdAt)}</Text>
          {expanded ? <View>
            {scope === 'sent' ? <Text style={styles.cardCopy}>{item.status === 'answered' ? item.responseText : item.status === 'declined' ? t('requests.references.sentDeclined') : item.status === 'accepted' ? t('requests.references.sentAccepted') : t('requests.references.waitingPending')}</Text> : null}
            {scope === 'received' && item.status === 'pending' ? <View style={styles.actionRow}><Pressable accessibilityRole="button" disabled={busy} onPress={() => void decide(item, 'declined')} style={styles.secondaryAction}><Text style={styles.secondaryActionText}>{t('requests.references.decline')}</Text></Pressable><Pressable accessibilityRole="button" disabled={busy} onPress={() => void decide(item, 'accepted')} style={styles.primaryAction}><Text style={styles.primaryActionText}>{t('requests.references.accept')}</Text></Pressable></View> : null}
            {scope === 'received' && item.status === 'accepted' ? <><TextInput accessibilityLabel={t('requests.references.yourResponse')} maxLength={5000} multiline onChangeText={(value) => setDrafts((current) => ({ ...current, [item.id]: value }))} placeholder={t('requests.references.responsePlaceholder')} placeholderTextColor={colors.muted} style={styles.responseInput} value={drafts[item.id] ?? ''} /><Pressable accessibilityRole="button" disabled={busy || !drafts[item.id]?.trim()} onPress={() => void respond(item)} style={[styles.primaryAction, { marginTop: 10 }]}><Text style={styles.primaryActionText}>{busy ? t('requests.references.submitting') : t('requests.references.submitResponse')}</Text></Pressable></> : null}
            {scope === 'received' && item.status === 'answered' ? <Text style={styles.cardCopy}>{item.responseText}</Text> : null}
            {scope === 'received' && item.status === 'declined' ? <Text style={styles.cardCopy}>{t('requests.references.youDeclined')}</Text> : null}
          </View> : null}
        </View>
        <MaterialIcons color={colors.muted} name={expanded ? 'expand-less' : 'expand-more'} size={22} />
      </Pressable>;
    }}
  />;
}
