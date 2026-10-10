import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View } from 'react-native';

import { AuthProvider, useAuth } from '@/src/context/AuthContext';
import { SupportProvider } from '@/src/context/SupportContext';
import { rootLayoutStyles as styles } from '@/src/styles';
import { colors } from '@/src/theme';

function RootNavigator() {
  const { isAuthenticated, loading, user } = useAuth();
  const isProvider = Boolean(user?.roles.includes('provider'));

  if (loading) {
    return (
      <View accessibilityLabel="Loading your session" style={styles.loading}>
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
        <Stack.Protected guard={false}>
          <Stack.Screen name="modal" />
        </Stack.Protected>
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <SupportProvider>
        <RootNavigator />
      </SupportProvider>
    </AuthProvider>
  );
}
