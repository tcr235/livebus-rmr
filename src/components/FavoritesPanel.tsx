import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LayoutGrid, MapPin, Star, X } from 'lucide-react-native';

import type { Stop } from '@/domain/models/transit';
import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface FavoritesPanelProps {
  visible: boolean;
  favoriteStops: Stop[];
  favoriteRouteIds: string[];
  topInset: number;
  onSelectStop: (stop: Stop) => void;
  onOpenWidgetConfig?: () => void;
  onClose: () => void;
}

export function FavoritesPanel({
  visible,
  favoriteStops,
  favoriteRouteIds,
  topInset,
  onSelectStop,
  onOpenWidgetConfig,
  onClose,
}: FavoritesPanelProps) {
  const theme = useTheme();

  const styles = useMemo(
    () =>
      StyleSheet.create({
        card: {
          position: 'absolute',
          top: topInset + 64,
          left: spacing.lg,
          right: spacing.lg,
          maxHeight: 340,
          backgroundColor: theme.surface.card,
          borderRadius: radii.lg,
          borderWidth: 1,
          borderColor: theme.surface.border,
          padding: spacing.md,
          gap: spacing.sm,
          zIndex: 25,
          ...elevation.floating,
        },
        header: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        },
        titleRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
        },
        title: {
          fontSize: typography.sizes.subtitle,
          fontWeight: '800',
          color: theme.surface.textPrimary,
        },
        closeBtn: {
          width: 36,
          height: 36,
          alignItems: 'center',
          justifyContent: 'center',
        },
        stopRow: {
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: touchTargetMin,
          gap: spacing.sm,
          borderBottomWidth: 1,
          borderBottomColor: theme.surface.border,
          paddingVertical: spacing.xs,
        },
        stopName: {
          flex: 1,
          fontSize: typography.sizes.body,
          fontWeight: '600',
          color: theme.surface.textPrimary,
        },
        empty: {
          fontSize: typography.sizes.body,
          color: theme.surface.textSecondary,
          paddingVertical: spacing.sm,
        },
        widgetBtn: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: touchTargetMin,
          borderRadius: radii.md,
          borderWidth: 1,
          borderColor: theme.surface.border,
          backgroundColor: theme.surface.subtle,
          paddingHorizontal: spacing.md,
          gap: spacing.xs,
        },
        widgetBtnText: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.accent.primary,
        },
      }),
    [theme, topInset]
  );

  if (!visible) {
    return null;
  }

  return (
    <View style={styles.card} testID="favorites-panel">
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Star size={18} color={theme.favorite.active} fill={theme.favorite.active} />
          <Text style={styles.title}>Favoritos</Text>
        </View>
        <Pressable accessibilityRole="button"
          testID="favorites-panel-close"
          style={styles.closeBtn}
          onPress={onClose}
          accessibilityLabel="Fechar favoritos"
        >
          <X size={18} color={theme.surface.textPrimary} />
        </Pressable>
      </View>

      <ScrollView>
        {favoriteStops.length === 0 ? (
          <Text style={styles.empty}>
            Nenhuma parada favoritada ainda. Toque na estrela de uma parada ou linha.
          </Text>
        ) : (
          favoriteStops.map((stop) => (
            <Pressable accessibilityRole="button"
              key={stop.stopId}
              testID={`favorite-stop-item-${stop.stopId}`}
              style={styles.stopRow}
              onPress={() => onSelectStop(stop)}
            >
              <MapPin size={16} color={theme.accent.primary} />
              <Text style={styles.stopName} numberOfLines={1}>
                {stop.stopName}
              </Text>
            </Pressable>
          ))
        )}

        {favoriteRouteIds.length > 0 ? (
          <Text style={styles.empty}>
            {favoriteRouteIds.length} linha(s) favorita(s) salvas para filtro rápido nas paradas.
          </Text>
        ) : null}
      </ScrollView>

      {onOpenWidgetConfig ? (
        <Pressable
          testID="open-widget-config-button"
          style={styles.widgetBtn}
          onPress={onOpenWidgetConfig}
          accessibilityRole="button"
          accessibilityLabel="Configurar widget na tela inicial"
        >
          <LayoutGrid size={16} color={theme.accent.primary} />
          <Text style={styles.widgetBtnText}>Configurar widget na tela inicial</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
