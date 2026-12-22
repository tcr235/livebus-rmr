import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Bus, MapPin, Radio } from 'lucide-react-native';

import { computeApproachProgress } from '@/domain/tracking/computeApproachProgress';
import type { FocusSelection, TrackedBus } from '@/domain/models/transit';
import { radii, spacing, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface LiveTrackingPipViewProps {
  selection: FocusSelection;
  trackedBuses: TrackedBus[];
  initialEtaSeconds: number | null;
  initialDistanceMeters: number | null;
}

export function LiveTrackingPipView({
  selection,
  trackedBuses,
  initialEtaSeconds,
  initialDistanceMeters,
}: LiveTrackingPipViewProps) {
  const theme = useTheme();
  const primaryBus = trackedBuses[0] ?? null;

  const progress = useMemo(
    () =>
      computeApproachProgress({
        routeShortName: selection.routeShortName,
        stopName: selection.stop.stopName,
        etaSeconds: primaryBus?.etaSeconds ?? 0,
        distanceMeters: primaryBus?.distanceToTargetMeters ?? 0,
        initialEtaSeconds,
        initialDistanceMeters,
        source: primaryBus?.source ?? 'estimated_schedule',
        trafficLabel: primaryBus?.trafficLabel,
      }),
    [initialDistanceMeters, initialEtaSeconds, primaryBus, selection]
  );

  const barRatio = Math.max(0.05, Math.min(1, progress.progressPercent / 100));

  const styles = useMemo(
    () =>
      StyleSheet.create({
        root: {
          flex: 1,
          backgroundColor: theme.surface.card,
          padding: spacing.md,
          justifyContent: 'space-between',
          gap: spacing.xs,
        },
        headerRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.xs,
        },
        linePill: {
          paddingHorizontal: spacing.sm,
          paddingVertical: 3,
          borderRadius: radii.sm,
          backgroundColor: theme.accent.primary,
        },
        linePillText: {
          fontSize: typography.sizes.caption,
          fontWeight: '800',
          color: theme.accent.primaryText,
          ...typography.tabularNums,
        },
        stopName: {
          flex: 1,
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        etaRow: {
          flexDirection: 'row',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: spacing.xs,
        },
        etaText: {
          fontSize: typography.sizes.etaHero,
          fontWeight: '800',
          color: theme.surface.textPrimary,
          ...typography.tabularNums,
        },
        distText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.surface.textSecondary,
          ...typography.tabularNums,
        },
        progressRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
        },
        track: {
          flex: 1,
          height: 8,
          borderRadius: radii.pill,
          backgroundColor: theme.surface.subtle,
          overflow: 'hidden',
        },
        fill: {
          width: `${Math.round(barRatio * 100)}%`,
          height: '100%',
          borderRadius: radii.pill,
          backgroundColor: progress.isArriving ? theme.traffic.fluid : theme.accent.primary,
        },
        footerRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        },
        sourceRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
        },
        sourceText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.surface.textSecondary,
        },
        statusText: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
          ...typography.tabularNums,
        },
      }),
    [barRatio, progress.isArriving, theme]
  );

  return (
    <View style={styles.root} testID="live-tracking-pip-view">
      <View style={styles.headerRow}>
        <View style={styles.linePill} testID="pip-line-badge">
          <Text style={styles.linePillText}>{selection.routeShortName}</Text>
        </View>
        <Text style={styles.stopName} numberOfLines={1}>
          {selection.stop.stopName}
        </Text>
      </View>

      <View style={styles.etaRow}>
        <Text style={styles.etaText} testID="pip-eta">
          {primaryBus ? progress.etaLabel : 'Aguardando'}
        </Text>
        <Text style={styles.distText}>
          {primaryBus ? progress.distanceLabel : '--'}
        </Text>
      </View>

      <View style={styles.progressRow} testID="pip-progress-bar">
        <Bus size={14} color={theme.accent.primary} />
        <View style={styles.track}>
          <View style={styles.fill} />
        </View>
        <MapPin size={14} color={theme.traffic.fluid} />
      </View>

      <View style={styles.footerRow}>
        <View style={styles.sourceRow}>
          <Radio
            size={12}
            color={primaryBus?.source === 'realtime' ? theme.traffic.fluid : theme.accent.primary}
          />
          <Text style={styles.sourceText}>{progress.sourceShortLabel}</Text>
        </View>
        <Text style={styles.statusText} numberOfLines={1}>
          {progress.statusText}
        </Text>
      </View>
    </View>
  );
}
