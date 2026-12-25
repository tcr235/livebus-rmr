import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { MainMapScreen } from '@/components/MainMapScreen';
import { type AppRepositories, getAppRepositories } from '@/data/db/appRepos';
import { parseWidgetRouteParams } from '@/domain/widget/deepLinks';
import { spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

export default function HomeScreen() {
  const theme = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{
    action?: string | string[];
    stopId?: string | string[];
    routeId?: string | string[];
    directionId?: string | string[];
    tripId?: string | string[];
    place?: string | string[];
  }>();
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
          setError(err instanceof Error ? err.message : 'Erro ao inicializar SQLite local');
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  const deepLinkTarget = useMemo(
    () => parseWidgetRouteParams(params),
    [params]
  );

  const handleOpenWidgetConfig = useCallback(() => {
    router.push('/widget-config');
  }, [router]);

  const handleDeepLinkHandled = useCallback(() => {
    router.setParams({
      action: undefined,
      stopId: undefined,
      routeId: undefined,
      directionId: undefined,
      tripId: undefined,
      place: undefined,
    });
  }, [router]);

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
          Preparando base GTFS de Recife e Olinda...
        </Text>
      </View>
    );
  }

  return (
    <MainMapScreen
      transitRepo={repos.transitRepo}
      favoritesRepo={repos.favoritesRepo}
      savedPlacesRepo={repos.savedPlacesRepo}
      deepLinkTarget={deepLinkTarget}
      onDeepLinkHandled={handleDeepLinkHandled}
      onOpenWidgetConfig={handleOpenWidgetConfig}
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
