import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { House } from 'lucide-react-native';

import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface GoHomeButtonProps {
  bottomOffset: number;
  onPress: () => void;
}

/** "Me leve pra casa": 1 toque, zona do polegar (canto inferior esquerdo). */
export function GoHomeButton({ bottomOffset, onPress }: GoHomeButtonProps) {
  const theme = useTheme();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        pill: {
          position: 'absolute',
          left: spacing.lg,
          bottom: bottomOffset,
          minHeight: touchTargetMin,
          paddingHorizontal: spacing.lg,
          borderRadius: radii.pill,
          backgroundColor: theme.surface.card,
          borderWidth: 1,
          borderColor: theme.accent.primary,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
          zIndex: 15,
          ...elevation.floating,
        },
        text: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.accent.primary,
        },
      }),
    [bottomOffset, theme]
  );

  return (
    <Pressable
      testID="go-home-button"
      style={styles.pill}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Me leve pra casa a partir da minha localização"
    >
      <House size={18} color={theme.accent.primary} />
      <Text style={styles.text}>Me leve pra casa</Text>
    </Pressable>
  );
}
