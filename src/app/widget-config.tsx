import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';

import { WidgetConfigScreen } from '@/components/WidgetConfigScreen';
import { type AppRepositories, getAppRepositories } from '@/data/db/appRepos';
import { spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

export default function WidgetConfigRoute() {
  const router = useRouter();
  const theme = useTheme();
  const [repos, setRepos] = useState<AppRepositories | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    getAppRepositories()
      .then((loaded) => {
        if (mounted) setRepos(loaded);
      })
      .catch((err) => {
        if (mounted) {
          setError(err instanceof Error ? err.message : 'Erro ao abrir SQLite local');
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  };

  if (error) {
    return (
      <View style={[styles.center, { backgroundColor: theme.surface.background }]}>
        <Text style={[styles.message, { color: theme.surface.textPrimary }]}>{error}</Text>
      </View>
    );
  }

  if (!repos) {
    return (
      <View style={[styles.center, { backgroundColor: theme.surface.background }]}>
        <ActivityIndicator size="large" color={theme.accent.primary} />
        <Text style={[styles.message, { color: theme.surface.textSecondary }]}>
          Carregando favoritos...
        </Text>
      </View>
    );
  }

  return (
    <WidgetConfigScreen
      transitRepo={repos.transitRepo}
      favoritesRepo={repos.favoritesRepo}
      onBack={handleBack}
    />
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    gap: spacing.sm,
  },
  message: {
    fontSize: typography.sizes.body,
    fontWeight: '600',
    textAlign: 'center',
  },
});
