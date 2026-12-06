import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { MainMapScreen } from '@/components/MainMapScreen';
import { openExpoTransitExecutor, openExpoUserExecutor } from '@/data/db/expoSqliteAdapter';
import { FavoritesRepository } from '@/data/db/favoritesRepository';
import { TransitRepository } from '@/data/db/transitRepository';
import { spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface ReposBundle {
  transitRepo: TransitRepository;
  favoritesRepo: FavoritesRepository;
}

export default function HomeScreen() {
  const theme = useTheme();
  const [repos, setRepos] = useState<ReposBundle | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    const init = async () => {
      try {
        const [transitDb, userDb] = await Promise.all([
          openExpoTransitExecutor(),
          openExpoUserExecutor(),
        ]);
        const favoritesRepo = new FavoritesRepository(userDb);
        await favoritesRepo.initUserSchema();
        if (!mounted) return;
        setRepos({
          transitRepo: new TransitRepository(transitDb),
          favoritesRepo,
        });
      } catch (err) {
        if (!mounted) return;
        setError(err instanceof Error ? err.message : 'Erro ao inicializar SQLite local');
      }
    };
    void init();
    return () => {
      mounted = false;
    };
  }, []);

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
