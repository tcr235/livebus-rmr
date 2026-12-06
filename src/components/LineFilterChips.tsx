import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Star } from 'lucide-react-native';

import type { Route } from '@/domain/models/transit';
import { radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface LineFilterChipsProps {
  routes: Route[];
  selectedRouteId: string | null;
  onlyFavorites: boolean;
  quickFilterText: string;
  onSelectRoute: (routeId: string | null) => void;
  onToggleOnlyFavorites: () => void;
  onChangeQuickFilterText: (text: string) => void;
}

export function LineFilterChips({
  routes,
  selectedRouteId,
  onlyFavorites,
  quickFilterText,
  onSelectRoute,
  onToggleOnlyFavorites,
  onChangeQuickFilterText,
}: LineFilterChipsProps) {
  const theme = useTheme();

  const styles = useMemo(
    () =>
      StyleSheet.create({
        wrapper: {
          gap: spacing.sm,
          paddingBottom: spacing.sm,
        },
        quickInput: {
          minHeight: 40,
          backgroundColor: theme.surface.subtle,
          borderRadius: radii.md,
          borderWidth: 1,
          borderColor: theme.surface.border,
          paddingHorizontal: spacing.md,
          fontSize: typography.sizes.body,
          color: theme.surface.textPrimary,
        },
        topRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
        },
        row: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
          paddingRight: spacing.lg,
        },
        chip: {
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: touchTargetMin - 8,
          paddingHorizontal: spacing.md,
          borderRadius: radii.pill,
          borderWidth: 1,
          borderColor: theme.surface.border,
          backgroundColor: theme.surface.subtle,
          gap: spacing.xs,
        },
        chipActive: {
          backgroundColor: theme.accent.primary,
          borderColor: theme.accent.primary,
        },
        chipFavActive: {
          backgroundColor: theme.favorite.active,
          borderColor: theme.favorite.active,
        },
        chipText: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        chipTextActive: {
          color: theme.accent.primaryText,
        },
      }),
    [theme]
  );

  return (
    <View style={styles.wrapper}>
      <View style={styles.topRow}>
        <Pressable
          testID="line-filter-favorites-toggle"
          style={[styles.chip, onlyFavorites && styles.chipFavActive]}
          onPress={onToggleOnlyFavorites}
        >
          <Star
            size={14}
            color={onlyFavorites ? theme.surface.textPrimary : theme.favorite.active}
            fill={onlyFavorites ? theme.surface.textPrimary : 'transparent'}
          />
          <Text style={styles.chipText}>Apenas favoritas</Text>
        </Pressable>

        {routes.length > 3 ? (
          <TextInput
            testID="line-quick-filter-input"
            style={[styles.quickInput, { flex: 1 }]}
            value={quickFilterText}
            onChangeText={onChangeQuickFilterText}
            placeholder="Filtrar linha..."
            placeholderTextColor={theme.surface.textMuted}
            autoCorrect={false}
          />
        ) : null}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        <Pressable
          testID="line-filter-chip-all"
          style={[styles.chip, selectedRouteId === null && !onlyFavorites && styles.chipActive]}
          onPress={() => onSelectRoute(null)}
        >
          <Text
            style={[
              styles.chipText,
              selectedRouteId === null && !onlyFavorites && styles.chipTextActive,
            ]}
          >
            Todas
          </Text>
        </Pressable>

        {routes.map((route) => {
          const active = selectedRouteId === route.routeId;
          return (
            <Pressable
              key={route.routeId}
              testID={`line-filter-chip-${route.routeShortName}`}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => onSelectRoute(active ? null : route.routeId)}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {route.routeShortName}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
