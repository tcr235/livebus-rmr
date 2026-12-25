import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { DAY_TYPE_LABELS, DAY_TYPES, type DayType } from '@/domain/gtfs/dayType';
import { radii, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface DayTypeChipsProps {
  /** Prefixo dos testIDs: `${testIdPrefix}-day-chip-${dayType}`. */
  testIdPrefix: string;
  value: DayType;
  onSelect: (dayType: DayType) => void;
  /** Subconjunto de tipos exibidos (padrão: todos). */
  options?: readonly DayType[];
}

export function DayTypeChips({ testIdPrefix, value, onSelect, options = DAY_TYPES }: DayTypeChipsProps) {
  const theme = useTheme();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        row: { gap: spacing.xs, alignItems: 'center' },
        chip: {
          minHeight: 36,
          paddingHorizontal: spacing.md,
          borderRadius: radii.pill,
          borderWidth: 1,
          borderColor: theme.surface.border,
          backgroundColor: theme.surface.subtle,
          alignItems: 'center',
          justifyContent: 'center',
        },
        chipActive: { backgroundColor: theme.accent.primary, borderColor: theme.accent.primary },
        text: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        textActive: { color: theme.accent.primaryText },
      }),
    [theme]
  );

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
    >
      {options.map((dayType) => {
        const selected = dayType === value;
        return (
          <Pressable
            key={dayType}
            testID={`${testIdPrefix}-day-chip-${dayType}`}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            style={[styles.chip, selected && styles.chipActive]}
            onPress={() => onSelect(dayType)}
          >
            <Text style={[styles.text, selected && styles.textActive]}>
              {DAY_TYPE_LABELS[dayType]}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
