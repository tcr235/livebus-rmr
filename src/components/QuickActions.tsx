import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Info, Layers, LocateFixed, Star } from 'lucide-react-native';

import { elevation, radii, spacing, touchTargetMin } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface QuickActionsProps {
  bottomOffset: number;
  hasFavorites: boolean;
  hasExtraLayersActive?: boolean;
  onCenterGps: () => void;
  onOpenFavorites: () => void;
  onOpenLayers?: () => void;
  onOpenAbout?: () => void;
}

export function QuickActions({
  bottomOffset,
  hasFavorites,
  hasExtraLayersActive = false,
  onCenterGps,
  onOpenFavorites,
  onOpenLayers,
  onOpenAbout,
}: QuickActionsProps) {
  const theme = useTheme();

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          position: 'absolute',
          right: spacing.lg,
          bottom: bottomOffset,
          gap: spacing.sm,
          zIndex: 15,
        },
        fab: {
          width: touchTargetMin,
          height: touchTargetMin,
          borderRadius: radii.pill,
          backgroundColor: theme.surface.card,
          borderWidth: 1,
          borderColor: theme.surface.border,
          alignItems: 'center',
          justifyContent: 'center',
          ...elevation.floating,
        },
        fabActive: {
          borderColor: theme.micromobility.bike,
        },
        activeDot: {
          position: 'absolute',
          top: 9,
          right: 9,
          width: 8,
          height: 8,
          borderRadius: radii.pill,
          backgroundColor: theme.micromobility.bike,
          borderWidth: 1.5,
          borderColor: theme.surface.card,
        },
      }),
    [bottomOffset, theme]
  );

  return (
    <View style={styles.container}>
      {onOpenLayers ? (
        <Pressable accessibilityRole="button"
          testID="map-layers-button"
          style={[styles.fab, hasExtraLayersActive && styles.fabActive]}
          onPress={onOpenLayers}
          accessibilityLabel="Abrir camadas do mapa"
        >
          <Layers
            size={21}
            color={hasExtraLayersActive ? theme.micromobility.bike : theme.surface.textPrimary}
          />
          {hasExtraLayersActive ? <View style={styles.activeDot} /> : null}
        </Pressable>
      ) : null}

      {onOpenAbout ? (
        <Pressable
          testID="quick-about-button"
          style={styles.fab}
          onPress={onOpenAbout}
          accessibilityRole="button"
          accessibilityLabel="Abrir sobre, fontes de dados e aviso legal"
        >
          <Info size={21} color={theme.surface.textPrimary} />
        </Pressable>
      ) : null}

      <Pressable accessibilityRole="button"
        testID="quick-favorites-button"
        style={styles.fab}
        onPress={onOpenFavorites}
        accessibilityLabel="Abrir favoritos"
      >
        <Star
          size={22}
          color={hasFavorites ? theme.favorite.active : theme.surface.textPrimary}
          fill={hasFavorites ? theme.favorite.active : 'transparent'}
        />
      </Pressable>

      <Pressable accessibilityRole="button"
        testID="quick-gps-button"
        style={styles.fab}
        onPress={onCenterGps}
        accessibilityLabel="Centralizar na minha localização"
      >
        <LocateFixed size={22} color={theme.accent.primary} />
      </Pressable>
    </View>
  );
}
