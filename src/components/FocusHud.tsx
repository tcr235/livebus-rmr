import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Bell, Bus, MapPin, PictureInPicture2, Radio, X } from 'lucide-react-native';

import type { AlightMonitorProgress } from '@/domain/alightAlert/types';
import {
  buildDistanceSpokenLabel,
  buildFocusSpokenLabel,
  spokenSourceLabel,
  toSpokenSource,
} from '@/domain/accessibility/spokenLabels';
import { computeApproachProgress } from '@/domain/tracking/computeApproachProgress';
import type { FocusSelection, TrackedBus } from '@/domain/models/transit';
import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useFontScale } from '@/theme/useFontScale';
import { useTheme } from '@/theme/useTheme';

import { AlightAlertStatusCard } from './AlightAlertStatusCard';

interface FocusHudProps {
  selection: FocusSelection | null;
  trackedBuses: TrackedBus[];
  initialEtaSeconds?: number | null;
  initialDistanceMeters?: number | null;
  keepWidgetOnExit?: boolean;
  bottomInset: number;
  alightAlertActive?: boolean;
  alightAlertProgress?: AlightMonitorProgress | null;
  alightAlertGpsError?: string | null;
  onOpenAlightAlert?: () => void;
  onChangeAlightStop?: () => void;
  onCancelAlightAlert?: () => void;
  onToggleKeepWidgetOnExit?: () => void;
  onOpenLineDetails?: (selection: FocusSelection) => void;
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

export function FocusHud({
  selection,
  trackedBuses,
  initialEtaSeconds = null,
  initialDistanceMeters = null,
  keepWidgetOnExit = true,
  bottomInset,
  alightAlertActive = false,
  alightAlertProgress = null,
  alightAlertGpsError = null,
  onOpenAlightAlert,
  onChangeAlightStop,
  onCancelAlightAlert,
  onToggleKeepWidgetOnExit,
  onOpenLineDetails,
  onExit,
}: FocusHudProps) {
  const theme = useTheme();
  const font = useFontScale();
  const fs = { maxFontSizeMultiplier: font.maxFontSizeMultiplier };
  const primaryBus = trackedBuses[0] ?? null;

  const progress = useMemo(() => {
    if (!selection || !primaryBus) return null;
    return computeApproachProgress({
      routeShortName: selection.routeShortName,
      stopName: selection.stop.stopName,
      etaSeconds: primaryBus.etaSeconds,
      distanceMeters: primaryBus.distanceToTargetMeters,
      initialEtaSeconds,
      initialDistanceMeters,
      source: primaryBus.source,
      trafficLabel: primaryBus.trafficLabel,
    });
  }, [initialDistanceMeters, initialEtaSeconds, primaryBus, selection]);

  const progressRatio = progress ? Math.max(0.05, Math.min(1, progress.progressPercent / 100)) : 0;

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
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        },
        lineGroup: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
          flex: 1,
          minWidth: 160,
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
          minHeight: font.minHeight(touchTargetMin - 6),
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
          flexWrap: 'wrap',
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
        progressRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
        },
        progressTrack: {
          flex: 1,
          height: 6,
          borderRadius: radii.pill,
          backgroundColor: theme.surface.subtle,
          overflow: 'hidden',
        },
        progressFill: {
          width: `${Math.round(progressRatio * 100)}%`,
          height: '100%',
          borderRadius: radii.pill,
          backgroundColor: progress?.isArriving ? theme.traffic.fluid : theme.accent.primary,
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
        widgetToggle: {
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: spacing.sm,
          paddingVertical: 4,
          borderRadius: radii.pill,
          borderWidth: 1,
          borderColor: keepWidgetOnExit ? theme.accent.primary : theme.surface.border,
          backgroundColor: keepWidgetOnExit ? theme.accent.primarySoft : theme.surface.subtle,
          gap: 4,
        },
        widgetToggleText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: keepWidgetOnExit ? theme.accent.primary : theme.surface.textSecondary,
        },
        alightBtn: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: font.minHeight(touchTargetMin - 6),
          paddingHorizontal: spacing.md,
          borderRadius: radii.pill,
          borderWidth: 1,
          borderColor: theme.accent.primary,
          backgroundColor: theme.accent.primarySoft,
          gap: spacing.xs,
        },
        alightBtnText: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.accent.primary,
        },
      }),
    [bottomInset, font, keepWidgetOnExit, progress?.isArriving, progressRatio, theme, trafficBg, trafficColor]
  );

  if (!selection) {
    return null;
  }

  const spokenSource = toSpokenSource(primaryBus?.source ?? 'estimated_schedule');
  const spokenSummary = buildFocusSpokenLabel({
    routeShortName: selection.routeShortName,
    stopName: selection.stop.stopName,
    etaSeconds: primaryBus ? primaryBus.etaSeconds : null,
    source: spokenSource,
    awaitingDeparture: primaryBus?.status === 'awaiting_departure',
  });
  const spokenDistance = primaryBus
    ? `${buildDistanceSpokenLabel(primaryBus.distanceToTargetMeters)} na rota`
    : 'aguardando operação';

  return (
    <View
      style={styles.container}
      testID="focus-hud"
      accessibilityRole="summary"
      accessibilityLabel={spokenSummary}
    >
      <View style={styles.topRow}>
        <View style={styles.lineGroup}>
          {onOpenLineDetails ? (
            <Pressable
              style={styles.lineBadge}
              testID="focus-hud-line-badge"
              accessibilityRole="button"
              accessibilityLabel={`Abrir ficha da linha ${selection.routeShortName}`}
              onPress={() => onOpenLineDetails(selection)}
            >
              <Text {...fs} style={styles.lineBadgeText}>{selection.routeShortName}</Text>
            </Pressable>
          ) : (
            <View style={styles.lineBadge} testID="focus-hud-line-badge">
              <Text {...fs} style={styles.lineBadgeText}>{selection.routeShortName}</Text>
            </View>
          )}
          <View style={styles.routeInfo}>
            <Text {...fs} style={styles.headsign} numberOfLines={font.lines(1)}>
              Sentido {selection.tripHeadsign}
            </Text>
            <Text {...fs} style={styles.stopName} numberOfLines={font.lines(1)}>
              Até {selection.stop.stopName}
            </Text>
          </View>
        </View>

        <Pressable
          testID="focus-exit-button"
          style={styles.exitBtn}
          onPress={onExit}
          accessibilityRole="button"
          accessibilityLabel="Sair do Modo Foco"
          accessibilityHint="Para de acompanhar este ônibus e remove-o do mapa"
        >
          <X size={16} color={theme.surface.textPrimary} />
          <Text {...fs} style={styles.exitText}>Sair</Text>
        </Pressable>
      </View>

      <View
        style={styles.metricsRow}
        accessible
        accessibilityRole="text"
        accessibilityLabel={`${spokenSummary}. ${spokenDistance}`}
      >
        <Text {...fs} testID="focus-hud-eta" style={styles.etaText}>
          {primaryBus ? formatEta(primaryBus.etaSeconds, primaryBus.status) : 'Sem veículo ativo'}
        </Text>
        <Text {...fs} testID="focus-hud-distance" style={styles.distanceText}>
          {primaryBus
            ? `${formatDistance(primaryBus.distanceToTargetMeters)} na rota${trackedBuses.length > 1 ? ` · ${trackedBuses.length} ônibus` : ''}`
            : 'Aguardando operação'}
        </Text>
      </View>

      {progress ? (
        <View style={styles.progressRow} testID="focus-hud-progress">
          <Bus size={14} color={theme.accent.primary} />
          <View style={styles.progressTrack}>
            <View style={styles.progressFill} />
          </View>
          <MapPin size={14} color={theme.traffic.fluid} />
        </View>
      ) : null}

      <View style={styles.badgesRow}>
        <View
          style={styles.sourceBadge}
          testID="focus-hud-source-badge"
          accessible
          accessibilityLabel={`Fonte: ${spokenSourceLabel(spokenSource)}`}
        >
          <Radio
            size={13}
            color={primaryBus?.source === 'realtime' ? theme.traffic.fluid : theme.accent.primary}
          />
          <Text {...fs} style={styles.sourceText}>
            {primaryBus ? primaryBus.sourceLabel : 'Estimado · Tabela'}
          </Text>
        </View>

        {primaryBus ? (
          <View style={styles.trafficBadge} testID="focus-hud-traffic-badge">
            <Text {...fs} style={styles.trafficText}>{primaryBus.trafficLabel}</Text>
          </View>
        ) : null}

        {onToggleKeepWidgetOnExit ? (
          <Pressable
            testID="focus-keep-widget-toggle"
            style={styles.widgetToggle}
            onPress={onToggleKeepWidgetOnExit}
            accessibilityRole="switch"
            accessibilityState={{ checked: keepWidgetOnExit }}
            accessibilityLabel="Manter widget ao sair do aplicativo"
          >
            <PictureInPicture2
              size={13}
              color={keepWidgetOnExit ? theme.accent.primary : theme.surface.textSecondary}
            />
            <Text {...fs} style={styles.widgetToggleText}>
              {keepWidgetOnExit ? 'Widget ativo ao sair' : 'Manter widget ao sair'}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {alightAlertActive && alightAlertProgress && onCancelAlightAlert ? (
        <AlightAlertStatusCard
          variant="embedded"
          routeShortName={selection.routeShortName}
          progress={alightAlertProgress}
          gpsError={alightAlertGpsError}
          onChangeStop={onChangeAlightStop}
          onCancel={onCancelAlightAlert}
        />
      ) : onOpenAlightAlert ? (
        <Pressable
          testID="focus-alight-alert-button"
          style={styles.alightBtn}
          onPress={onOpenAlightAlert}
          accessibilityRole="button"
          accessibilityLabel="Ativar alerta de desembarque"
        >
          <Bell size={15} color={theme.accent.primary} />
          <Text {...fs} style={styles.alightBtnText}>Me avise para descer</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
