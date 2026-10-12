import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, TextInput, View } from 'react-native';

import { serviceRequestsApi } from '@/src/api/serviceRequests';
import { marketplaceApi } from '@/src/api/marketplace';
import { supportStyles as styles } from '@/src/styles';
import { colors } from '@/src/theme';
import type { ReferenceRequest } from '@/src/types/serviceRequests';

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default function CustomerReferencesScreen({ bottomContentInset = 0, header }: {
  bottomContentInset?: number; header: ReactElement;
}) {
  const params = useLocalSearchParams<{ scope?: string | string[]; referenceId?: string | string[] }>();
  const [scope, setScope] = useState<'sent' | 'received'>(first(params.scope) === 'received' ? 'received' : 'sent');
  const [items, setItems] = useState<ReferenceRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(first(params.referenceId) ?? null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [providerNames, setProviderNames] = useState(new Map<string, string>());

  useEffect(() => { setScope(first(params.scope) === 'received' ? 'received' : 'sent'); }, [params.scope]);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const result = await serviceRequestsApi.listReferenceRequests(scope, 1, 100);
      setItems(result.referenceRequests);
      const ids = [...new Set(result.referenceRequests.map((item) => item.providerId))];
      const providers = await Promise.allSettled(ids.map((id) => marketplaceApi.provider(id)));
      setProviderNames(new Map(ids.flatMap((id, index) => providers[index].status === 'fulfilled'
        ? [[id, providers[index].value.provider.businessName] as const] : [])));
    } catch { setError('Unable to load reference requests.'); }
    finally { setLoading(false); }
  }, [scope]);
  useEffect(() => { void load(); }, [load]);

  const replace = (next: ReferenceRequest) => setItems((current) => current.map((item) => item.id === next.id ? next : item));
  const decide = async (item: ReferenceRequest, decision: 'accepted' | 'declined') => {
    if (busyId) return;
    setBusyId(item.id); setError('');
    try { replace((await serviceRequestsApi.decideReferenceRequest(item.id, decision)).referenceRequest); }
    catch { setError('Unable to save this decision.'); }
    finally { setBusyId(null); }
  };
  const respond = async (item: ReferenceRequest) => {
    const responseText = drafts[item.id]?.trim();
    if (!responseText || busyId) return;
    setBusyId(item.id); setError('');
    try {
      replace((await serviceRequestsApi.respondReferenceRequest(item.id, responseText)).referenceRequest);
      setDrafts((current) => ({ ...current, [item.id]: '' }));
    } catch { setError('Unable to submit this response.'); }
    finally { setBusyId(null); }
  };

  return <FlatList
    contentContainerStyle={[styles.listContent, { paddingBottom: bottomContentInset + 24 }]}
    data={items}
    keyExtractor={(item) => item.id}
    ListHeaderComponent={<>{header}<View style={styles.tabs}>{(['sent', 'received'] as const).map((tab) => <Pressable key={tab} onPress={() => setScope(tab)} style={[styles.tab, scope === tab && styles.tabActive]}><Text style={[styles.tabText, scope === tab && styles.tabTextActive]}>{tab === 'sent' ? 'Sent' : 'Received'}</Text></Pressable>)}</View>{error ? <Text style={styles.error}>{error}</Text> : null}</>}
    ListEmptyComponent={loading ? <View style={styles.center}><ActivityIndicator color={colors.primary} /></View> : <View style={styles.center}><MaterialIcons color={colors.primary} name="question-answer" size={46} /><Text style={styles.stateTitle}>{scope === 'sent' ? 'No references requested yet' : 'No reference requests received'}</Text><Text style={styles.stateCopy}>{scope === 'sent' ? 'Open a service request to ask a previous customer.' : 'Requests sent to you will appear here.'}</Text></View>}
    onRefresh={() => void load()}
    refreshing={loading}
    renderItem={({ item }) => {
      const expanded = expandedId === item.id;
      const busy = busyId === item.id;
      return <Pressable onPress={() => setExpandedId(expanded ? null : item.id)} style={styles.card}>
        <View style={styles.avatar}><MaterialIcons color={colors.primary} name="question-answer" size={23} /></View>
        <View style={styles.grow}>
          <Text style={styles.cardTitle}>{providerNames.get(item.providerId) || (scope === 'sent' ? 'Sent reference' : 'Reference request')} · {item.status}</Text>
          <Text style={styles.cardCopy}>{item.requestMessage || 'No specific question was included.'}</Text>
          <Text style={styles.time}>{new Date(item.createdAt).toLocaleString()}</Text>
          {expanded ? <View>
            {scope === 'sent' ? <Text style={styles.cardCopy}>{item.status === 'answered' ? item.responseText : item.status === 'declined' ? 'The previous customer declined this request.' : item.status === 'accepted' ? 'The previous customer accepted and can now reply.' : 'Waiting for a previous customer to respond.'}</Text> : null}
            {scope === 'received' && item.status === 'pending' ? <View style={styles.actionRow}><Pressable disabled={busy} onPress={() => void decide(item, 'declined')} style={styles.secondaryAction}><Text style={styles.secondaryActionText}>Decline</Text></Pressable><Pressable disabled={busy} onPress={() => void decide(item, 'accepted')} style={styles.primaryAction}><Text style={styles.primaryActionText}>Accept</Text></Pressable></View> : null}
            {scope === 'received' && item.status === 'accepted' ? <><TextInput maxLength={5000} multiline onChangeText={(value) => setDrafts((current) => ({ ...current, [item.id]: value }))} placeholder="Write your response…" placeholderTextColor={colors.muted} style={styles.responseInput} value={drafts[item.id] ?? ''} /><Pressable disabled={busy || !drafts[item.id]?.trim()} onPress={() => void respond(item)} style={[styles.primaryAction, { marginTop: 10 }]}><Text style={styles.primaryActionText}>{busy ? 'Submitting…' : 'Submit response'}</Text></Pressable></> : null}
            {scope === 'received' && item.status === 'answered' ? <Text style={styles.cardCopy}>{item.responseText}</Text> : null}
            {scope === 'received' && item.status === 'declined' ? <Text style={styles.cardCopy}>You declined this request.</Text> : null}
          </View> : null}
        </View>
        <MaterialIcons color={colors.muted} name={expanded ? 'expand-less' : 'expand-more'} size={22} />
      </Pressable>;
    }}
  />;
}
