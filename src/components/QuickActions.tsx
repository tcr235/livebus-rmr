import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { LocateFixed, Star } from 'lucide-react-native';

import { elevation, radii, spacing, touchTargetMin } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface QuickActionsProps {
  bottomOffset: number;
  hasFavorites: boolean;
  onCenterGps: () => void;
  onOpenFavorites: () => void;
}

export function QuickActions({
  bottomOffset,
  hasFavorites,
  onCenterGps,
  onOpenFavorites,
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
      }),
    [bottomOffset, theme]
  );

  return (
    <View style={styles.container}>
      <Pressable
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

      <Pressable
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
