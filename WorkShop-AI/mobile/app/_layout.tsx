import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AuthProvider, useAuth } from '@/src/context/AuthContext';
import { colors } from '@/src/theme';

function RootNavigator() {
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return <View style={styles.loading} accessibilityLabel="Loading your session"><ActivityIndicator size="large" color={colors.primary} /></View>;
  }

  return (
    <>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
        <Stack.Protected guard={!isAuthenticated}><Stack.Screen name="(auth)" /></Stack.Protected>
        <Stack.Protected guard={isAuthenticated}><Stack.Screen name="home" /></Stack.Protected>
        <Stack.Protected guard={false}><Stack.Screen name="(tabs)" /><Stack.Screen name="modal" /></Stack.Protected>
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return <AuthProvider><RootNavigator /></AuthProvider>;
}

const styles = StyleSheet.create({ loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background } });
