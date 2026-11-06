import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Animated, Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { colors } from '../../theme';
import { formatDateTime } from '../../utils/format';
import { styles } from './styles';

export interface RecentConversationEntry { id: string; title: string | null; updatedAt: string | null }

export function AssistantDrawer({ visible, currentId, entries, loading, onClose, onNew, onSelect }: {
  visible: boolean; currentId?: string; entries: RecentConversationEntry[]; loading: boolean;
  onClose(): void; onNew(): void; onSelect(id: string): void;
}) {
  const { t } = useTranslation();
  const width = Math.min(340, useWindowDimensions().width * 0.86);
  const offset = useRef(new Animated.Value(-width)).current;
  useEffect(() => {
    if (!visible) { offset.setValue(-width); return; }
    offset.setValue(-width);
    Animated.timing(offset, { toValue: 0, duration: 180, useNativeDriver: true }).start();
  }, [offset, visible, width]);
  return <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
    <View style={styles.drawerLayer}>
      <Pressable accessibilityLabel={t('assistant.page.closeConversations')} accessibilityRole="button" onPress={onClose} style={styles.drawerBackdrop} />
      <Animated.View style={[styles.drawer, { width, transform: [{ translateX: offset }] }]}>
        <View style={styles.drawerHeader}>
          <Text accessibilityRole="header" style={styles.heading}>{t('assistant.page.conversations')}</Text>
          <Pressable accessibilityLabel={t('assistant.page.closeConversations')} accessibilityRole="button" onPress={onClose} style={styles.iconButton}>
            <MaterialIcons color={colors.text} name="close" size={23} />
          </Pressable>
        </View>
        <Pressable accessibilityRole="button" onPress={onNew} style={styles.drawerNew}>
          <MaterialIcons color={colors.primary} name="add" size={21} /><Text style={styles.buttonText}>{t('assistant.page.newConversation')}</Text>
        </Pressable>
        <Text style={styles.drawerLabel}>{t('assistant.recents.title')}</Text>
        <ScrollView contentContainerStyle={styles.drawerList}>
          {loading ? <Text style={styles.muted}>{t('assistant.recents.loading')}</Text> : null}
          {!loading && !entries.length ? <Text style={styles.muted}>{t('assistant.recents.empty')}</Text> : null}
          {entries.map((entry, index) => <Pressable accessibilityRole="button" accessibilityState={{ selected: entry.id === currentId }} key={entry.id}
            onPress={() => onSelect(entry.id)} style={[styles.drawerItem, entry.id === currentId && styles.drawerItemActive]}>
            <Text numberOfLines={2} style={styles.heading}>{entry.title ?? t('assistant.recents.untitled', { number: index + 1 })}</Text>
            {entry.updatedAt ? <Text style={styles.muted}>{t('assistant.recents.lastActive', { date: formatDateTime(entry.updatedAt) })}</Text> : null}
          </Pressable>)}
        </ScrollView>
        <Text style={styles.muted}>{t('assistant.recents.notice')}</Text>
      </Animated.View>
    </View>
  </Modal>;
}
