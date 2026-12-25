import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Flag } from 'lucide-react-native';

import { DAY_TYPE_LABELS, type DayType } from '@/domain/gtfs/dayType';
import type { ScheduleEntry } from '@/domain/models/transit';
import {
  findLastDepartureKeys,
  isPostMidnightDeparture,
  scheduleEntryKey,
} from '@/domain/schedule/lastDeparture';
import { radii, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface FullScheduleGridProps {
  entries: readonly ScheduleEntry[];
  dayType: DayType;
}

export function FullScheduleGrid({ entries, dayType }: FullScheduleGridProps) {
  const theme = useTheme();
  const lastKeys = useMemo(() => findLastDepartureKeys(entries), [entries]);
  const styles = useMemo(
    () =>
      StyleSheet.create({
        emptyBox: {
          backgroundColor: theme.surface.subtle,
          borderRadius: radii.md,
          padding: spacing.lg,
          alignItems: 'center',
        },
        emptyText: {
          fontSize: typography.sizes.body,
          color: theme.surface.textSecondary,
          textAlign: 'center',
        },
        gridContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
        timeCell: {
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
          borderRadius: radii.sm,
          borderWidth: 1,
          borderColor: theme.surface.border,
          backgroundColor: theme.surface.card,
          minWidth: 74,
          alignItems: 'center',
          gap: 2,
        },
        timeCellPast: { opacity: 0.45, backgroundColor: theme.surface.subtle },
        timeCellLast: {
          borderColor: theme.traffic.intense,
          backgroundColor: theme.traffic.intenseSoft,
        },
        timeText: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.surface.textPrimary,
          ...typography.tabularNums,
        },
        lastBadge: { flexDirection: 'row', alignItems: 'center', gap: 3 },
        lastBadgeText: { fontSize: 10, fontWeight: '800', color: theme.traffic.intense },
      }),
    [theme]
  );

  if (entries.length === 0) {
    return (
      <View style={styles.emptyBox}>
        <Text style={styles.emptyText}>
          {dayType === 'today'
            ? 'Nenhuma partida programada hoje para esta linha.'
            : `Nenhuma partida programada para ${DAY_TYPE_LABELS[dayType].toLowerCase()} nesta linha.`}
        </Text>
      </View>
    );
  }

  return (
    <ScrollView horizontal={false} testID="full-schedule-grid">
      <View style={styles.gridContainer}>
        {entries.map((entry) => {
          const isLast = lastKeys.has(scheduleEntryKey(entry));
          return (
            <View
              key={scheduleEntryKey(entry)}
              testID={isLast ? 'schedule-last-bus-cell' : undefined}
              style={[
                styles.timeCell,
                entry.isPast && styles.timeCellPast,
                isLast && styles.timeCellLast,
              ]}
            >
              <Text style={styles.timeText}>{entry.scheduledTime}</Text>
              {isLast ? (
                <View style={styles.lastBadge} testID="schedule-last-bus-badge">
                  <Flag size={10} color={theme.traffic.intense} />
                  <Text style={styles.lastBadgeText}>
                    {isPostMidnightDeparture(entry) ? 'Último · madrugada' : 'Último ônibus'}
                  </Text>
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}
