import type { PropsWithChildren } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { authScreenStyles as styles } from '@/src/styles';
import { BrandMark } from './BrandMark';

export function AuthScreen({ children, compact = false }: PropsWithChildren<{ compact?: boolean }>) {
  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.flex}>
        <ScrollView
          bounces={false}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled">
          <View style={[styles.hero, compact && styles.compactHero]}>
            <BrandMark light />
            <View style={styles.art}>
              <View style={styles.sun} />
              <View style={styles.house}>
                <View style={styles.roof} />
                <View style={styles.door} />
              </View>
              <View style={styles.person} />
            </View>
          </View>
          <View style={styles.sheet}>{children}</View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
