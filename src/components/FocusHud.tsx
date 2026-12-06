import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Radio, X } from 'lucide-react-native';

import type { FocusSelection, TrackedBus } from '@/domain/models/transit';
import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface FocusHudProps {
  selection: FocusSelection | null;
  trackedBuses: TrackedBus[];
  bottomInset: number;
  onExit: () => void;
}

function formatDistance(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(1).replace('.', ',')} km`;
  }
  return `${Math.max(0, Math.round(meters))} m`;
}

function formatEta(etaSeconds: number, status: TrackedBus['status']): string {
  if (status === 'awaiting_departure') {
    const mins = Math.max(1, Math.round(etaSeconds / 60));
    return `Saída · ${mins} min`;
  }
  if (etaSeconds < 60) {
    return 'Chegando';
  }
  const mins = Math.round(etaSeconds / 60);
  return `${mins} min`;
}

export function FocusHud({ selection, trackedBuses, bottomInset, onExit }: FocusHudProps) {
  const theme = useTheme();
  const primaryBus = trackedBuses[0] ?? null;

  const trafficColor =
    primaryBus?.trafficLevel === 'intense'
      ? theme.traffic.intense
      : primaryBus?.trafficLevel === 'moderate'
        ? theme.traffic.moderate
        : theme.traffic.fluid;

  const trafficBg =
    primaryBus?.trafficLevel === 'intense'
      ? theme.traffic.intenseSoft
      : primaryBus?.trafficLevel === 'moderate'
        ? theme.traffic.moderateSoft
        : theme.traffic.fluidSoft;

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          position: 'absolute',
          left: spacing.lg,
          right: spacing.lg,
          bottom: Math.max(bottomInset, spacing.md) + spacing.sm,
          backgroundColor: theme.surface.card,
          borderRadius: radii.lg,
          borderWidth: 1,
          borderColor: theme.surface.border,
          padding: spacing.md,
          gap: spacing.sm,
          zIndex: 30,
          ...elevation.hud,
        },
        topRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        },
        lineGroup: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
          flex: 1,
        },
        lineBadge: {
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.xs + 2,
          borderRadius: radii.sm,
          backgroundColor: theme.accent.primary,
        },
        lineBadgeText: {
          color: theme.accent.primaryText,
          fontSize: typography.sizes.body,
          fontWeight: '800',
          ...typography.tabularNums,
        },
        routeInfo: {
          flex: 1,
        },
        headsign: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        stopName: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
        },
        exitBtn: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: touchTargetMin - 6,
          paddingHorizontal: spacing.md,
          borderRadius: radii.pill,
          backgroundColor: theme.surface.subtle,
          borderWidth: 1,
          borderColor: theme.surface.border,
          gap: spacing.xs,
        },
        exitText: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        metricsRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        },
        etaText: {
          fontSize: typography.sizes.etaHero,
          fontWeight: '800',
          color: theme.surface.textPrimary,
          ...typography.tabularNums,
        },
        distanceText: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.surface.textSecondary,
          ...typography.tabularNums,
        },
        badgesRow: {
          flexDirection: 'row',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: spacing.sm,
        },
        sourceBadge: {
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: spacing.sm,
          paddingVertical: 4,
          borderRadius: radii.pill,
          backgroundColor: theme.surface.subtle,
          gap: spacing.xs,
        },
        sourceText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        trafficBadge: {
          paddingHorizontal: spacing.sm,
          paddingVertical: 4,
          borderRadius: radii.pill,
          backgroundColor: trafficBg,
        },
        trafficText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: trafficColor,
        },
      }),
    [bottomInset, theme, trafficBg, trafficColor]
  );

  if (!selection) {
    return null;
  }

  return (
    <View style={styles.container} testID="focus-hud">
      <View style={styles.topRow}>
        <View style={styles.lineGroup}>
          <View style={styles.lineBadge} testID="focus-hud-line-badge">
            <Text style={styles.lineBadgeText}>{selection.routeShortName}</Text>
          </View>
          <View style={styles.routeInfo}>
            <Text style={styles.headsign} numberOfLines={1}>
              Sentido {selection.tripHeadsign}
            </Text>
            <Text style={styles.stopName} numberOfLines={1}>
              Até {selection.stop.stopName}
            </Text>
          </View>
        </View>

        <Pressable testID="focus-exit-button" style={styles.exitBtn} onPress={onExit}>
          <X size={16} color={theme.surface.textPrimary} />
          <Text style={styles.exitText}>Sair</Text>
        </Pressable>
      </View>

      <View style={styles.metricsRow}>
        <Text testID="focus-hud-eta" style={styles.etaText}>
          {primaryBus ? formatEta(primaryBus.etaSeconds, primaryBus.status) : 'Sem veículo ativo'}
        </Text>
        <Text testID="focus-hud-distance" style={styles.distanceText}>
          {primaryBus
            ? `${formatDistance(primaryBus.distanceToTargetMeters)} na rota${trackedBuses.length > 1 ? ` · ${trackedBuses.length} ônibus` : ''}`
            : 'Aguardando operação'}
        </Text>
      </View>

      <View style={styles.badgesRow}>
        <View style={styles.sourceBadge} testID="focus-hud-source-badge">
          <Radio
            size={13}
            color={primaryBus?.source === 'realtime' ? theme.traffic.fluid : theme.accent.primary}
          />
          <Text style={styles.sourceText}>
            {primaryBus ? primaryBus.sourceLabel : 'Estimado · Tabela'}
          </Text>
        </View>

        {primaryBus ? (
          <View style={styles.trafficBadge} testID="focus-hud-traffic-badge">
            <Text style={styles.trafficText}>{primaryBus.trafficLabel}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}
