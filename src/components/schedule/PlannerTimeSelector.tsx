import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CalendarClock, Minus, Plus } from 'lucide-react-native';

import { formatSecondsToHHMM } from '@/domain/gtfs/time';
import type { PlanTimeMode, PlanTimeSpec } from '@/domain/routing/planTimeSpec';
import { radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { DayTypeChips } from './DayTypeChips';

const MODE_OPTIONS: readonly { mode: PlanTimeMode; label: string }[] = [
  { mode: 'now', label: 'Sair agora' },
  { mode: 'depart', label: 'Sair às' },
  { mode: 'arrive', label: 'Chegar até' },
];

interface PlannerTimeSelectorProps {
  timeSpec: PlanTimeSpec;
  onSelectMode: (mode: PlanTimeMode) => void;
  onSelectDayType: (dayType: PlanTimeSpec['dayType']) => void;
  onStepTime: (deltaSteps: number) => void;
}

export function PlannerTimeSelector({
  timeSpec,
  onSelectMode,
  onSelectDayType,
  onStepTime,
}: PlannerTimeSelectorProps) {
  const theme = useTheme();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        wrap: { gap: spacing.xs },
        labelRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
        label: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.surface.textSecondary,
        },
        modeRow: { flexDirection: 'row', gap: spacing.xs },
        chip: {
          flex: 1,
          minHeight: 36,
          paddingHorizontal: spacing.sm,
          borderRadius: radii.pill,
          borderWidth: 1,
          borderColor: theme.surface.border,
          backgroundColor: theme.surface.subtle,
          alignItems: 'center',
          justifyContent: 'center',
        },
        chipActive: { backgroundColor: theme.accent.primary, borderColor: theme.accent.primary },
        chipText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        chipTextActive: { color: theme.accent.primaryText },
        stepperRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.md,
        },
        stepBtn: {
          width: touchTargetMin,
          height: touchTargetMin,
          borderRadius: radii.pill,
          backgroundColor: theme.surface.subtle,
          alignItems: 'center',
          justifyContent: 'center',
        },
        timeText: {
          minWidth: 84,
          textAlign: 'center',
          fontSize: typography.sizes.title,
          fontWeight: '800',
          color: theme.surface.textPrimary,
          ...typography.tabularNums,
        },
      }),
    [theme]
  );

  const showTime = timeSpec.mode !== 'now';

  return (
    <View style={styles.wrap} testID="planner-time-selector">
      <View style={styles.labelRow}>
        <CalendarClock size={14} color={theme.surface.textSecondary} />
        <Text style={styles.label}>Quando</Text>
      </View>
      <View style={styles.modeRow}>
        {MODE_OPTIONS.map(({ mode, label }) => {
          const selected = timeSpec.mode === mode;
          return (
            <Pressable
              key={mode}
              testID={`planner-time-mode-${mode}`}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              style={[styles.chip, selected && styles.chipActive]}
              onPress={() => onSelectMode(mode)}
            >
              <Text style={[styles.chipText, selected && styles.chipTextActive]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>

      {showTime ? (
        <>
          <View style={styles.stepperRow}>
            <Pressable accessibilityRole="button"
              testID="planner-time-decrement"
              style={styles.stepBtn}
              onPress={() => onStepTime(-1)}
              accessibilityLabel="Antecipar 15 minutos"
            >
              <Minus size={18} color={theme.surface.textPrimary} />
            </Pressable>
            <Text testID="planner-time-value" style={styles.timeText}>
              {formatSecondsToHHMM(timeSpec.secondsOfDay)}
            </Text>
            <Pressable accessibilityRole="button"
              testID="planner-time-increment"
              style={styles.stepBtn}
              onPress={() => onStepTime(1)}
              accessibilityLabel="Adiar 15 minutos"
            >
              <Plus size={18} color={theme.surface.textPrimary} />
            </Pressable>
          </View>
          <DayTypeChips
            testIdPrefix="planner"
            value={timeSpec.dayType}
            onSelect={onSelectDayType}
          />
        </>
      ) : null}
    </View>
  );
}
