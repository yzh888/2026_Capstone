import { StripeProvider } from '@stripe/stripe-react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import type { ReactElement } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { AuthProvider, useAuth } from '@/src/context/AuthContext';
import { SupportProvider } from '@/src/context/SupportContext';
import { LanguageProvider, useLanguageReady } from '@/src/i18n/LanguageProvider';
import { rootLayoutStyles as styles } from '@/src/styles';
import { colors } from '@/src/theme';

const STRIPE_PUBLISHABLE_KEY =
  process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim() || '';

function MobileStripeProvider({ children }: { children: ReactElement }) {
  if (!STRIPE_PUBLISHABLE_KEY) return children;
  return (
    <StripeProvider
      publishableKey={STRIPE_PUBLISHABLE_KEY}
      urlScheme="workshop-ai">
      {children}
    </StripeProvider>
  );
}

function RootNavigator() {
  const { isAuthenticated, loading, user } = useAuth();
  const { t } = useTranslation();
  const languageReady = useLanguageReady();
  const isProvider = Boolean(user?.roles.includes('provider'));

  if (loading || !languageReady) {
    return (
      <View accessibilityLabel={t('loadingSession')} style={styles.loading}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  return (
    <>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false, contentStyle: styles.stackContent }}>
        <Stack.Protected guard={!isAuthenticated}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        <Stack.Protected guard={isAuthenticated && !isProvider}>
          <Stack.Screen name="(tabs)" />
        </Stack.Protected>
        <Stack.Protected guard={isAuthenticated && isProvider}>
          <Stack.Screen name="(provider)" />
        </Stack.Protected>
        <Stack.Screen name="help" options={{ headerShown: true, title: t('nav.helpCenter') }} />
        <Stack.Protected guard={false}>
          <Stack.Screen name="modal" />
        </Stack.Protected>
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <LanguageProvider>
      <MobileStripeProvider>
        <AuthProvider>
          <SupportProvider>
            <RootNavigator />
          </SupportProvider>
        </AuthProvider>
      </MobileStripeProvider>
    </LanguageProvider>
  );
}
