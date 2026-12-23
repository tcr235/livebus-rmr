import React from 'react';
import { StyleSheet } from 'react-native';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AppErrorBoundary, ErrorRecoveryView } from '@/components/AppErrorBoundary';

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <ErrorRecoveryView
      error={error}
      onRetry={() => {
        void retry();
      }}
    />
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.container}>
      <SafeAreaProvider>
        <StatusBar style="auto" />
        <AppErrorBoundary>
          <Stack screenOptions={{ headerShown: false }} />
        </AppErrorBoundary>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
