import { providerProfileFormStyles } from '../../styles/provider/profileForm';
import { profileSaveCopy } from '../../content/profileSave';
import { ProviderVerification } from '@/src/components/verification/ProviderVerification';
import { verificationCopy } from '@/src/content/providerVerification';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PrimaryButton } from '@/src/components/Buttons';
import { LanguageSelector } from '@/src/components/LanguageSelector';
import { LocationAutocomplete } from '@/src/components/search/LocationAutocomplete';
import { accountStatusText, failureMessage, verificationText } from '@/src/components/provider/providerLabels';
import { useAuth } from '@/src/context/AuthContext';
import { providerApi, type ProviderFile, type ProviderWorkspace } from '@/src/api/provider';
import i18n, { formatLocale } from '@/src/i18n';
import { colors, radius, spacing } from '@/src/theme';
import { userMessageText, type UserMessage } from '@/src/utils/errors';
import { formatDate, formatNumber } from '@/src/utils/format';
import type { LocationSuggestion } from '@/src/types/search';
import { formatLocationLabel } from '@/src/utils/location';

type FieldName = 'businessName' | 'profileDescription' | 'experienceYears';
type UploadKind = 'avatar' | 'portfolio' | 'credential';
// The backend accepts only these Geoapify result types as a public service area.
const SERVICE_AREA_RESULT_TYPES = ['city', 'county', 'district', 'suburb'] as const;
const errorText = (error: unknown) => failureMessage(error, 'providerWorkspace.profilePage.genericError');
const radiusValue = (value: string) => { const parsed = Number(value); return Number.isFinite(parsed) && parsed > 0 ? parsed : null; };
const fileFrom = (asset: { uri: string; fileName?: string | null; mimeType?: string | null }, fallback: string): ProviderFile => ({ uri: asset.uri, name: asset.fileName || fallback, mimeType: asset.mimeType || 'image/jpeg' });

function formatMemberSince(value?: string) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return formatDate(date, { month: 'long', year: 'numeric' });
}

function profileCompleteness(data: ProviderWorkspace) {
  const present = [Boolean(data.provider.businessName.trim()), Boolean(data.provider.profileDescription?.trim()), data.provider.experienceYears > 0, Boolean(data.provider.profileImageUrl), data.services.length > 0, data.serviceAreas.length > 0, data.portfolio.length > 0, data.availability.some((item) => item.isAvailable)];
  return Math.round((present.filter(Boolean).length / present.length) * 100);
}

function FieldEditor({ editing, label, multiline, onCancel, onChange, onEdit, onSave, saving, value, feedback, saveError }: { feedback?: string; saveError?: UserMessage | null; editing: boolean; label: string; multiline?: boolean; onCancel(): void; onChange(value: string): void; onEdit(): void; onSave(): void; saving: boolean; value: string }) {
  const { t } = useTranslation();
  return <View style={styles.detailRow}><View style={styles.detailHeading}><Text style={styles.detailLabel}>{label}</Text>{!editing ? <Pressable disabled={saving} onPress={onEdit}><Text style={styles.edit}>{t('providerWorkspace.services.edit')}</Text></Pressable> : null}</View>{editing ? <><TextInput editable={!saving} accessibilityLabel={label} autoFocus multiline={multiline} onChangeText={onChange} style={[styles.input, multiline && styles.textarea]} textAlignVertical={multiline ? 'top' : 'center'} value={value} /><View style={styles.fieldActions}><Pressable disabled={saving} onPress={onCancel}><Text style={styles.cancel}>{t('providerWorkspace.profilePage.cancel')}</Text></Pressable><Pressable disabled={saving} onPress={onSave} style={[styles.save, saving && styles.dim]}><Text style={styles.saveText}>{saving ? t('providerWorkspace.common.saving') : t('providerWorkspace.profilePage.save')}</Text></Pressable></View></> : <Text style={styles.detailValue}>{value.trim() || t('providerWorkspace.profilePage.notProvided')}</Text>}{feedback && <Text accessibilityLiveRegion="polite" style={styles.copy}>{feedback}</Text>}{saveError && <Text accessibilityRole="alert" style={styles.error}>{userMessageText(saveError)}</Text>}</View>;
}

export default function ProviderProfileScreen() {
  const { user } = useAuth();
  return user ? <ProviderProfile key={user.id} /> : null;
}

function ProviderProfile() {
  const tabBarHeight = useBottomTabBarHeight();
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const [data, setData] = useState<ProviderWorkspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [error, setError] = useState<UserMessage | null>(null);
  const [editing, setEditing] = useState<FieldName | null>(null);
  const [draft, setDraft] = useState({ businessName: '', profileDescription: '', experienceYears: '' });
  const [resultField, setResultField] = useState<FieldName | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);
  const [profileSaveError, setProfileSaveError] = useState<UserMessage | null>(null);
  const [savingField, setSavingField] = useState<FieldName | null>(null);
  const [pending, setPending] = useState<Partial<Record<UploadKind, ProviderFile>>>({});
  const [uploading, setUploading] = useState<UploadKind | null>(null);
  const [areaLocation, setAreaLocation] = useState<LocationSuggestion | null>(null);
  const [radius, setRadius] = useState('10');
  const [areaBusy, setAreaBusy] = useState(false);
  const [editingAreaId, setEditingAreaId] = useState<string | null>(null);
  const [areaDrafts, setAreaDrafts] = useState<Record<string, string>>({});
  const [loggingOut, setLoggingOut] = useState(false);
  const saveFlight = useRef(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setData(null);
    setProfileSaved(false); setProfileSaveError(null); setResultField(null);
    setError(null);
    providerApi.workspace().then((workspace) => {
      if (!active) return;
      if (workspace.provider.userId !== user?.id) throw new Error('The signed-in provider changed. Please try again.');
      setData(workspace);
      setDraft({ businessName: workspace.provider.businessName, profileDescription: workspace.provider.profileDescription || '', experienceYears: String(workspace.provider.experienceYears || '') });
    }).catch((nextError) => active && setError(errorText(nextError))).finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [loadAttempt, user?.id]);

  useFocusEffect(useCallback(() => {
    let active = true;
    providerApi.workspace().then((workspace) => {
      if (!active || workspace.provider.userId !== user?.id) return;
      setData((current) => current ? { ...current, services: workspace.services, servicesPagination: workspace.servicesPagination } : current);
    }).catch(() => {});
    return () => { active = false; };
  }, [user?.id]));

  const activeServices = data?.services.filter((service) => service.status === 'active').length ?? 0;
  const hasAvailability = data?.availability.some((item) => item.isAvailable) ?? false;

  const resetDraft = () => {
    if (!data) return;
    setDraft({ businessName: data.provider.businessName, profileDescription: data.provider.profileDescription || '', experienceYears: String(data.provider.experienceYears || '') });
    setEditing(null);
    setProfileSaved(false); setProfileSaveError(null);
  };
  const isDirty = () => {
    if (!data || !editing) return false;
    const saved = editing === 'businessName' ? data.provider.businessName : editing === 'profileDescription' ? data.provider.profileDescription || '' : String(data.provider.experienceYears || '');
    return draft[editing] !== saved;
  };
  const editField = (field: FieldName) => {
    setProfileSaved(false);
    setProfileSaveError(null);
    if (editing && editing !== field && isDirty()) {
      Alert.alert(i18n.t('providerWorkspace.profilePage.discardTitle'), i18n.t('providerWorkspace.profilePage.discardMessage'), [{ text: i18n.t('providerWorkspace.profilePage.keepEditing'), style: 'cancel' }, { text: i18n.t('providerWorkspace.profilePage.discardChanges'), style: 'destructive', onPress: () => { resetDraft(); setEditing(field); } }]);
      return;
    }
    setEditing(field);
  };
  const saveField = async () => {
    if (!data || !editing || saveFlight.current) return;
    const field = editing;
    setResultField(field);
    setProfileSaved(false);
    setProfileSaveError(null);
    const value = draft[field].trim();
    if (field === 'businessName' && !value) { setProfileSaveError({ key: 'providerWorkspace.profilePage.businessNameRequired' }); return; }
    if (field === 'experienceYears' && (!/^\d+$/.test(value) || Number(value) < 0)) { setProfileSaveError({ key: 'providerWorkspace.profilePage.experienceInvalid' }); return; }
    const payload = field === 'businessName' ? { businessName: value } : field === 'profileDescription' ? { profileDescription: value || null } : { experienceYears: Number(value) };
    saveFlight.current = true; setSavingField(field); setError(null);
    try {
      const { provider } = await providerApi.updateProfile(payload);
      setData((current) => current ? { ...current, provider } : current);
      setDraft({ businessName: provider.businessName, profileDescription: provider.profileDescription || '', experienceYears: String(provider.experienceYears || '') });
      setEditing(null);
      setProfileSaved(true);
    } catch (nextError) { setProfileSaveError(errorText(nextError)); } finally { saveFlight.current = false; setSavingField(null); }
  };

  const chooseFile = async (kind: UploadKind) => {
    setError(null);
    if (kind === 'credential') {
      const result = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'], copyToCacheDirectory: true });
      if (!result.canceled) setPending((current) => ({ ...current, credential: fileFrom(result.assets[0], 'credential') }));
      return;
    }
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) { setError({ key: 'providerWorkspace.profilePage.mediaPermission' }); return; }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: kind === 'avatar', quality: 0.9 });
    if (!result.canceled) setPending((current) => ({ ...current, [kind]: fileFrom(result.assets[0], kind === 'avatar' ? 'avatar.jpg' : 'portfolio.jpg') }));
  };
  const upload = async (kind: UploadKind) => {
    const file = pending[kind];
    if (!file || !data || uploading) return;
    setUploading(kind); setError(null);
    try {
      if (kind === 'avatar') { const { provider } = await providerApi.uploadAvatar(data.provider.id, file); setData((current) => current ? { ...current, provider } : current); }
      if (kind === 'portfolio') { const { item } = await providerApi.uploadPortfolio(data.provider.id, file); setData((current) => current ? { ...current, portfolio: [item, ...current.portfolio] } : current); }
      if (kind === 'credential') { const { credential } = await providerApi.uploadCredential(data.provider.id, file, file.name); setData((current) => current ? { ...current, credentials: [credential, ...current.credentials] } : current); }
      setPending((current) => ({ ...current, [kind]: undefined }));
    } catch (nextError) { setError(errorText(nextError)); } finally { setUploading(null); }
  };

  const addArea = async () => {
    if (!data || areaBusy) return;
    const nextRadius = radiusValue(radius);
    if (!nextRadius) { setError({ key: 'providerWorkspace.profilePage.radiusInvalid' }); return; }
    if (!areaLocation) { setError({ key: 'providerWorkspace.profilePage.locationRequired' }); return; }
    setAreaBusy(true); setError(null);
    try {
      // A repeated area is rejected by the backend with SERVICE_AREA_EXISTS.
      const { serviceArea } = await providerApi.createArea(data.provider.id, areaLocation.selectionToken, nextRadius);
      setData((current) => current ? { ...current, serviceAreas: [...current.serviceAreas, serviceArea] } : current);
      setAreaLocation(null); setRadius('10');
    } catch (nextError) { setError(errorText(nextError)); } finally { setAreaBusy(false); }
  };
  const saveArea = async (id: string) => {
    const nextRadius = radiusValue(areaDrafts[id] || '');
    if (!nextRadius || areaBusy) { setError({ key: 'providerWorkspace.profilePage.radiusInvalid' }); return; }
    setAreaBusy(true); setError(null);
    try { const { serviceArea } = await providerApi.updateArea(id, nextRadius); setData((current) => current ? { ...current, serviceAreas: current.serviceAreas.map((area) => area.id === id ? serviceArea : area) } : current); setEditingAreaId(null); } catch (nextError) { setError(errorText(nextError)); } finally { setAreaBusy(false); }
  };
  const removeArea = (id: string) => Alert.alert(i18n.t('providerWorkspace.profilePage.removeAreaTitle'), i18n.t('providerWorkspace.profilePage.removeAreaMessage'), [{ text: i18n.t('providerWorkspace.profilePage.cancel'), style: 'cancel' }, { text: i18n.t('providerWorkspace.common.remove'), style: 'destructive', onPress: () => { if (areaBusy) return; setAreaBusy(true); void providerApi.deleteArea(id).then(() => setData((current) => current ? { ...current, serviceAreas: current.serviceAreas.filter((area) => area.id !== id) } : current)).catch((nextError) => setError(errorText(nextError))).finally(() => setAreaBusy(false)); } }]);
  const signOut = async () => { if (loggingOut) return; setLoggingOut(true); try { await logout(); } catch { setError({ key: 'providerWorkspace.profilePage.signOutFailed' }); } finally { setLoggingOut(false); } };

  if (loading || (data && data.provider.userId !== user?.id)) return <SafeAreaView edges={['top']} style={styles.safe}><View accessibilityLabel={t('providerWorkspace.profilePage.loading')} accessibilityState={{ busy: true }} style={styles.state}><ActivityIndicator color={colors.primary} size="large" /><Text style={styles.copy}>{t('providerWorkspace.profilePage.loading')}</Text></View></SafeAreaView>;
  if (!data) return <SafeAreaView edges={['top']} style={styles.safe}><State text={error ? userMessageText(error) : t('providerWorkspace.profilePage.unavailable')} /><PrimaryButton label={t('requests.shared.tryAgain')} onPress={() => setLoadAttempt(value => value + 1)} /><Pressable accessibilityRole="button" onPress={() => router.push('/help')} style={{ padding: spacing.md }}><Text style={styles.edit}>{t('providerWorkspace.profilePage.help')}</Text></Pressable><View style={{ padding: spacing.md }}><LanguageSelector /></View></SafeAreaView>;
  const completion = profileCompleteness(data);

  return <SafeAreaView edges={['top']} style={styles.safe}><KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView contentContainerStyle={[styles.content, { paddingBottom: tabBarHeight + spacing.xl }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
    <Text style={styles.eyebrow}>{t('providerWorkspace.mobile.kicker')}</Text><Text style={styles.title}>{t('providerWorkspace.profilePage.title')}</Text><Text style={styles.copy}>{t('providerWorkspace.profilePage.intro')}</Text>{error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{userMessageText(error)}</Text> : null}
    <ProviderIdentitySummary onEdit={() => editField('businessName')} provider={data.provider} user={user} />
    <View style={styles.completion}><View style={styles.completionHeader}><Text style={styles.heading}>{t('providerWorkspace.profilePage.completeness')}</Text><Text style={styles.completionValue}>{formatNumber(completion / 100, { style: 'percent' })}</Text></View><View style={styles.progressTrack}><View style={[styles.progress, { width: `${completion}%` }]} /></View></View>
    <View style={styles.card}><View style={styles.avatarRow}>{pending.avatar?.uri || data.provider.profileImageUrl ? <Image source={{ uri: pending.avatar?.uri || data.provider.profileImageUrl! }} style={styles.avatar} /> : <View style={styles.avatar}><MaterialIcons color={colors.primary} name="storefront" size={32} /></View>}<View style={styles.grow}><Text style={styles.heading}>{t('profile.editor.profilePhoto')}</Text><Text style={styles.copy}>{pending.avatar ? t('providerWorkspace.profilePage.readyToUpload') : data.provider.profileImageUrl ? t('providerWorkspace.profilePage.photoAdded') : t('providerWorkspace.profilePage.noPhoto')}</Text><Pressable disabled={uploading === 'avatar'} onPress={() => void chooseFile('avatar')}><Text style={styles.edit}>{pending.avatar ? t('providerWorkspace.profilePage.changeSelectedPhoto') : t('providerWorkspace.profilePage.choosePhoto')}</Text></Pressable></View></View>{pending.avatar ? <ActionPair busy={uploading === 'avatar'} onCancel={() => setPending((current) => ({ ...current, avatar: undefined }))} onSave={() => void upload('avatar')} saveLabel={uploading === 'avatar' ? t('profile.customer.uploading') : t('providerWorkspace.profilePage.uploadPhoto')} /> : null}</View>
    <View style={styles.card}><Text style={styles.heading}>{t('providerWorkspace.profilePage.businessDetails')}</Text><FieldEditor editing={editing === 'businessName'} label={t('profile.editor.businessName')} onCancel={resetDraft} onChange={(businessName) => { setProfileSaved(false); setDraft((current) => ({ ...current, businessName })); }} onEdit={() => editField('businessName')} onSave={() => void saveField()} saving={savingField !== null} value={draft.businessName} feedback={resultField === 'businessName' && profileSaved ? profileSaveCopy('profileSaved', i18n.language) : undefined} saveError={resultField === 'businessName' ? profileSaveError : null} /><FieldEditor editing={editing === 'profileDescription'} label={t('providerWorkspace.profilePage.aboutBusiness')} multiline onCancel={resetDraft} onChange={(profileDescription) => { setProfileSaved(false); setDraft((current) => ({ ...current, profileDescription })); }} onEdit={() => editField('profileDescription')} onSave={() => void saveField()} saving={savingField !== null} value={draft.profileDescription} feedback={resultField === 'profileDescription' && profileSaved ? profileSaveCopy('profileSaved', i18n.language) : undefined} saveError={resultField === 'profileDescription' ? profileSaveError : null} /><FieldEditor editing={editing === 'experienceYears'} label={t('profile.editor.experience')} onCancel={resetDraft} onChange={(experienceYears) => { setProfileSaved(false); setDraft((current) => ({ ...current, experienceYears })); }} onEdit={() => editField('experienceYears')} onSave={() => void saveField()} saving={savingField !== null} value={draft.experienceYears} feedback={resultField === 'experienceYears' && profileSaved ? profileSaveCopy('profileSaved', i18n.language) : undefined} saveError={resultField === 'experienceYears' ? profileSaveError : null} /></View>
    <View style={styles.card}><SummaryRow copy={t('providerWorkspace.profilePage.activeServices', { count: activeServices, formattedCount: formatNumber(activeServices) })} label={t('providerWorkspace.dashboard.manage')} onPress={() => router.navigate('/(provider)/services')} title={t('providerWorkspace.serviceEditor.title')} /></View>
    <View style={styles.card}><Text style={styles.heading}>{t('profile.editor.serviceAreas')}</Text><Text style={styles.copy}>{data.serviceAreas.length ? t('providerWorkspace.profilePage.areasAdded', { count: data.serviceAreas.length, formattedCount: formatNumber(data.serviceAreas.length) }) : t('providerWorkspace.profilePage.noAreas')}</Text>{data.serviceAreas.map((area) => <View key={area.id} style={styles.area}><View style={styles.areaHeader}><Text style={styles.listText}>{formatLocationLabel(area.location)}</Text>{editingAreaId !== area.id ? <View style={styles.actions}><Pressable disabled={areaBusy} onPress={() => { setAreaDrafts((current) => ({ ...current, [area.id]: String(area.radiusKm) })); setEditingAreaId(area.id); }}><Text style={styles.edit}>{t('providerWorkspace.profilePage.editRadius')}</Text></Pressable><Pressable disabled={areaBusy} onPress={() => removeArea(area.id)}><Text style={styles.remove}>{t('providerWorkspace.common.remove')}</Text></Pressable></View> : null}</View>{editingAreaId === area.id ? <View style={styles.radiusEditor}><TextInput keyboardType="decimal-pad" onChangeText={(value) => setAreaDrafts((current) => ({ ...current, [area.id]: value }))} style={[styles.input, styles.radiusInput]} value={areaDrafts[area.id]} /><Text style={styles.radiusUnit}>{t('profile.editor.km')}</Text><Pressable disabled={areaBusy} onPress={() => setEditingAreaId(null)}><Text style={styles.cancel}>{t('providerWorkspace.profilePage.cancel')}</Text></Pressable><Pressable disabled={areaBusy} onPress={() => void saveArea(area.id)} style={styles.save}><Text style={styles.saveText}>{areaBusy ? t('providerWorkspace.common.saving') : t('providerWorkspace.profilePage.save')}</Text></Pressable></View> : <Text style={styles.copy}>{t('profile.editor.radiusValue', { radius: formatNumber(area.radiusKm) })}</Text>}</View>)}<Text style={styles.label}>{t('providerWorkspace.profilePage.chooseLocation')}</Text><LocationAutocomplete allowedResultTypes={SERVICE_AREA_RESULT_TYPES} onChange={(location) => { if (!location) setAreaLocation(null); }} onSelectSuggestion={setAreaLocation} placeholder={t('providerWorkspace.profilePage.areaSearchPlaceholder')} value={areaLocation} /><InputField label={t('providerWorkspace.profilePage.radiusKm')} keyboardType="decimal-pad" onChangeText={setRadius} value={radius} /><Pressable disabled={areaBusy} onPress={() => void addArea()} style={[styles.addArea, areaBusy && styles.dim]}><Text style={styles.addAreaText}>{areaBusy ? t('providerWorkspace.profilePage.adding') : t('providerWorkspace.profilePage.addArea')}</Text></Pressable></View>
    <View style={styles.card}><Text style={styles.heading}>{t('providerWorkspace.profilePage.mediaTitle')}</Text>{data.credentials.length > 0 && <Text style={styles.copy}>{verificationCopy('Documents uploaded. Submit an application to begin the review.')}</Text>}<Text style={styles.copy}>{t('providerWorkspace.profilePage.portfolioCount', { count: data.portfolio.length, formattedCount: formatNumber(data.portfolio.length) })} · {t('providerWorkspace.profilePage.certificateCount', { count: data.credentials.length, formattedCount: formatNumber(data.credentials.length) })}</Text><UploadRow label={data.portfolio.length ? t('providerWorkspace.profilePage.addAnotherPortfolio') : t('providerWorkspace.profilePage.addPortfolio')} changeLabel={t('providerWorkspace.profilePage.changePortfolio')} pending={pending.portfolio} busy={uploading === 'portfolio'} onChoose={() => void chooseFile('portfolio')} onCancel={() => setPending((current) => ({ ...current, portfolio: undefined }))} onUpload={() => void upload('portfolio')} />{data.credentials.map(doc => <View key={doc.id} style={styles.area}><Text style={styles.label}>{doc.credentialName || doc.credentialTypeCode}</Text><Text style={styles.copy}>{verificationText(doc.verificationStatus)} · {verificationCopy('Expires')}: {doc.expiryDate || '—'}</Text></View>)}<UploadRow label={data.credentials.length ? t('providerWorkspace.profilePage.addAnotherCertificate') : t('providerWorkspace.profilePage.addCertificate')} changeLabel={t('providerWorkspace.profilePage.changeCertificate')} pending={pending.credential} busy={uploading === 'credential'} onChoose={() => void chooseFile('credential')} onCancel={() => setPending((current) => ({ ...current, credential: undefined }))} onUpload={() => void upload('credential')} /></View>
    <ProviderVerification profileDirty={isDirty()} data={data} locations={data.serviceAreas.flatMap(area => area.location ? [{ ...area.location, id: area.locationId }] : [])} onStatus={status => setData(current => current ? { ...current, provider: { ...current.provider, verificationStatus: status as ProviderWorkspace['provider']['verificationStatus'] } } : current)} />
    <View style={styles.card}><SummaryRow copy={hasAvailability ? t('providerWorkspace.profilePage.availabilitySet') : t('providerWorkspace.profilePage.availabilityNotSet')} label={hasAvailability ? t('providerWorkspace.dashboard.manage') : t('providerWorkspace.profilePage.setAvailability')} onPress={() => router.navigate('/(provider)/availability')} title={t('providerWorkspace.mobileDashboard.availability')} /></View>
    <View style={styles.card}><Text style={styles.heading}>{t('language.label')}</Text><LanguageSelector /></View>
    <Pressable accessibilityRole="button" onPress={() => router.push('/help')} style={{ paddingVertical: spacing.md }}><Text style={styles.edit}>{t('providerWorkspace.profilePage.help')}</Text></Pressable>
    <View style={styles.logoutSection}><PrimaryButton disabled={loggingOut} label={loggingOut ? t('providerWorkspace.profilePage.loggingOut') : t('providerWorkspace.profilePage.logOut')} loading={loggingOut} onPress={() => void signOut()} /></View>
  </ScrollView></KeyboardAvoidingView></SafeAreaView>;
}

function State({ text }: { text: string }) { return <View style={styles.state}><Text style={styles.error}>{text}</Text></View>; }
function ProviderIdentitySummary({ onEdit, provider, user }: { onEdit(): void; provider: ProviderWorkspace['provider']; user: ReturnType<typeof useAuth>['user'] }) {
  const { t } = useTranslation();
  const fallbackName = provider.businessName.trim() || user?.displayName?.trim() || t('providerWorkspace.mobileDashboard.nameFallback');
  const memberSince = formatMemberSince(user?.createdAt);
  const imageUri = provider.profileImageUrl;

  return <View style={styles.identityCard}>
    <Text style={styles.identityEyebrow}>{t('providerWorkspace.profilePage.accountKicker')}</Text>
    <View style={styles.identityHeader}>
      {imageUri ? <Image source={{ uri: imageUri }} style={styles.identityAvatar} /> : <View style={styles.identityAvatar}><Text style={styles.identityInitial}>{fallbackName.slice(0, 1).toLocaleUpperCase(formatLocale())}</Text></View>}
      <View style={styles.identityCopy}>
        <Text numberOfLines={2} style={styles.identityName}>{fallbackName}</Text>
        {!provider.businessName.trim() ? <Text style={styles.identityHint}>{t('providerWorkspace.profilePage.completeProfile')}</Text> : null}
        <Text numberOfLines={2} style={styles.identityEmail}>{user?.email || t('providerWorkspace.profilePage.noEmail')}</Text>
      </View>
    </View>
    <View style={styles.badges}>
      <View style={styles.statusBadge}><Text style={styles.statusBadgeText}>{accountStatusText(user?.accountStatus)}</Text></View>
      <View style={styles.statusBadge}><Text style={styles.statusBadgeText}>{t('register.provider')}</Text></View>
      <View style={styles.statusBadge}><Text style={styles.statusBadgeText}>{verificationText(provider.verificationStatus)}</Text></View>
    </View>
    {memberSince || user?.phone ? <View style={styles.identityDetails}>{memberSince ? <Text style={styles.identityMeta}>{t('profile.customer.memberSince', { date: memberSince })}</Text> : null}{user?.phone ? <Text numberOfLines={1} style={styles.identityMeta}>{user.phone}</Text> : null}</View> : null}
    <Pressable accessibilityLabel={t('profile.customer.editProfile')} accessibilityRole="button" onPress={onEdit} style={({ pressed }) => [styles.editProfileButton, pressed && styles.dim]}><Text style={styles.editProfileButtonText}>{t('profile.customer.editProfile')}</Text><MaterialIcons color={colors.white} name="edit" size={18} /></Pressable>
  </View>;
}
function InputField({ label, multiline, ...props }: { label: string; multiline?: boolean; value: string; keyboardType?: 'default' | 'decimal-pad'; onChangeText(value: string): void }) { return <View><Text style={styles.label}>{label}</Text><TextInput {...props} multiline={multiline} style={[styles.input, multiline && styles.textarea]} textAlignVertical={multiline ? 'top' : 'center'} /></View>; }
function SummaryRow({ title, copy, label, onPress }: { title: string; copy: string; label: string; onPress(): void }) { return <Pressable accessibilityLabel={`${label} ${title}`} accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.summaryRow, pressed && styles.dim]}><View style={styles.grow}><Text style={styles.heading}>{title}</Text><Text style={styles.copy}>{copy}</Text></View><View style={styles.manage}><Text style={styles.edit}>{label}</Text><MaterialIcons color={colors.primary} name="chevron-right" size={22} /></View></Pressable>; }
function ActionPair({ busy, onCancel, onSave, saveLabel }: { busy: boolean; onCancel(): void; onSave(): void; saveLabel: string }) { const { t } = useTranslation(); return <View style={styles.fieldActions}><Pressable disabled={busy} onPress={onCancel}><Text style={styles.cancel}>{t('providerWorkspace.profilePage.cancel')}</Text></Pressable><Pressable disabled={busy} onPress={onSave} style={[styles.save, busy && styles.dim]}><Text style={styles.saveText}>{saveLabel}</Text></Pressable></View>; }
function UploadRow({ label, changeLabel, pending, busy, onChoose, onCancel, onUpload }: { label: string; changeLabel: string; pending?: ProviderFile; busy: boolean; onChoose(): void; onCancel(): void; onUpload(): void }) { const { t } = useTranslation(); return <View style={styles.upload}><Pressable disabled={busy} onPress={onChoose}><Text style={styles.edit}>{pending ? changeLabel : label}</Text></Pressable>{pending ? <><Text style={styles.copy}>{pending.name}</Text><ActionPair busy={busy} onCancel={onCancel} onSave={onUpload} saveLabel={busy ? t('profile.customer.uploading') : t('providerWorkspace.profilePage.upload')} /></> : null}</View>; }

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background }, content: { padding: spacing.lg, gap: spacing.md }, state: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg }, eyebrow: { color: colors.primary, fontWeight: '800', fontSize: 12, letterSpacing: 1 }, title: { color: colors.text, fontSize: 30, fontWeight: '800' }, heading: { color: colors.text, fontSize: 18, fontWeight: '800' }, copy: { color: colors.muted, lineHeight: 20 }, error: { color: colors.error }, identityCard: { gap: spacing.sm, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, padding: spacing.md, borderRadius: radius.md }, identityEyebrow: { color: colors.primary, fontSize: 11, fontWeight: '900', letterSpacing: 1 }, identityHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md }, identityAvatar: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }, identityInitial: { color: colors.primary, fontWeight: '900', fontSize: 28 }, identityCopy: { flex: 1, gap: 2, minWidth: 0 }, identityName: { color: colors.text, fontSize: 20, fontWeight: '900', lineHeight: 25 }, identityHint: { color: colors.primary, fontWeight: '700', lineHeight: 18 }, identityEmail: { color: colors.muted, lineHeight: 19 }, badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }, statusBadge: { backgroundColor: colors.primarySoft, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 6 }, statusBadgeText: { color: colors.primary, fontSize: 12, fontWeight: '800' }, identityDetails: { gap: 3, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm }, identityMeta: { color: colors.muted, lineHeight: 19 }, editProfileButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, backgroundColor: colors.primary, borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: 11 }, editProfileButtonText: { color: colors.white, fontWeight: '800' }, card: providerProfileFormStyles.card, completion: { gap: spacing.sm, backgroundColor: colors.primarySoft, padding: spacing.md, borderRadius: radius.md }, completionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, completionValue: { color: colors.primary, fontWeight: '900', fontSize: 18 }, progressTrack: { height: 8, overflow: 'hidden', borderRadius: 4, backgroundColor: colors.surface }, progress: { height: '100%', borderRadius: 4, backgroundColor: colors.primary }, avatarRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md }, avatar: { width: 76, height: 76, borderRadius: 38, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }, detailRow: { gap: spacing.xs, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }, detailHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, detailLabel: { color: colors.muted, fontWeight: '800', fontSize: 12, textTransform: 'uppercase', letterSpacing: .5 }, detailValue: { color: colors.text, lineHeight: 21 }, edit: { color: colors.primary, fontWeight: '800' }, cancel: { color: colors.muted, fontWeight: '800', padding: 8 }, input: providerProfileFormStyles.input, textarea: { minHeight: 84 }, fieldActions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: spacing.sm }, save: { backgroundColor: colors.primary, borderRadius: radius.sm, paddingHorizontal: 13, paddingVertical: 9 }, saveText: { color: colors.white, fontWeight: '800' }, summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm, padding: spacing.xs, margin: -spacing.xs }, manage: { flexDirection: 'row', alignItems: 'center' }, grow: { flex: 1 }, area: { gap: spacing.xs, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }, areaHeader: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm }, listText: { color: colors.text, flex: 1, fontWeight: '700' }, actions: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }, remove: { color: colors.error, fontWeight: '700' }, radiusEditor: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs }, radiusInput: { flex: 1 }, radiusUnit: { color: colors.muted }, label: { color: colors.text, fontWeight: '700', fontSize: 13, marginTop: spacing.xs }, chips: { gap: spacing.xs, paddingVertical: 4 }, chip: { borderWidth: 1, borderColor: colors.border, paddingHorizontal: 11, paddingVertical: 8, borderRadius: radius.pill }, chipSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft }, chipText: { color: colors.text }, chipSelectedText: { color: colors.primary, fontWeight: '700' }, manual: { gap: spacing.xs, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }, addArea: { backgroundColor: colors.primary, borderRadius: radius.sm, padding: 13, alignItems: 'center', marginTop: spacing.xs }, addAreaText: { color: colors.white, fontWeight: '800', fontSize: 16 }, upload: { gap: spacing.xs, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }, logoutSection: { marginTop: spacing.xl }, dim: { opacity: 0.6 },
});
