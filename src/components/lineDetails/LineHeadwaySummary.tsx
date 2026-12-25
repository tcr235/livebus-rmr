import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { formatSecondsToHHMM } from '@/domain/gtfs/time';
import { formatHeadway } from '@/domain/lineDetails/headway';
import type { LineServiceSummary } from '@/domain/lineDetails/types';
import { radii, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface LineHeadwaySummaryProps {
  summary: LineServiceSummary;
}

/** Primeiro/último ônibus e frequência média por faixa horária (dados da tabela, não GPS). */
export function LineHeadwaySummary({ summary }: LineHeadwaySummaryProps) {
  const theme = useTheme();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        box: {
          backgroundColor: theme.surface.subtle,
          borderRadius: radii.md,
          padding: spacing.md,
          gap: spacing.sm,
        },
        row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
        label: { fontSize: typography.sizes.body, color: theme.surface.textSecondary },
        value: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.surface.textPrimary,
          ...typography.tabularNums,
        },
        band: { fontSize: typography.sizes.body, color: theme.surface.textPrimary },
        bandRange: { fontSize: typography.sizes.caption, color: theme.surface.textSecondary },
        divider: { height: 1, backgroundColor: theme.surface.border },
        empty: { fontSize: typography.sizes.body, color: theme.surface.textSecondary },
        note: { fontSize: typography.sizes.caption, color: theme.surface.textSecondary },
      }),
    [theme]
  );

  if (summary.tripCount === 0) {
    return (
      <View style={styles.box} testID="line-headway-summary">
        <Text style={styles.empty} testID="line-headway-empty">
          Sem viagens programadas neste tipo de dia.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.box} testID="line-headway-summary">
      <View style={styles.row}>
        <Text style={styles.label}>Primeiro ônibus</Text>
        <Text style={styles.value} testID="line-first-bus">
          {formatSecondsToHHMM(summary.firstDepartureSeconds ?? 0)}
        </Text>
      </View>
      <View style={styles.row}>
        <Text style={styles.label}>Último ônibus</Text>
        <Text style={styles.value} testID="line-last-bus">
          {formatSecondsToHHMM(summary.lastDepartureSeconds ?? 0)}
        </Text>
      </View>
      <View style={styles.divider} />
      {summary.bands.map((band) => (
        <View key={band.bandId} style={styles.row} testID={`line-headway-band-${band.bandId}`}>
          <View>
            <Text style={styles.band}>{band.label}</Text>
            <Text style={styles.bandRange}>{band.rangeLabel}</Text>
          </View>
          <Text style={styles.value} testID={`line-headway-value-${band.bandId}`}>
            {formatHeadway(band.averageHeadwayMinutes)}
          </Text>
        </View>
      ))}
      <Text style={styles.note}>Estimativa pela tabela de horários, não por GPS.</Text>
    </View>
  );
}
