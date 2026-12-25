import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AlertTriangle, BellRing, MapPin, RefreshCw, X } from 'lucide-react-native';

import {
  formatAlightDistance,
  formatAlightStageLabel,
  formatAlightStopsRemaining,
} from '@/domain/alightAlert/proximityEngine';
import type { AlightMonitorProgress } from '@/domain/alightAlert/types';
import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

interface AlightAlertStatusCardProps {
  variant: 'embedded' | 'floating';
  routeShortName: string;
  progress: AlightMonitorProgress;
  gpsError?: string | null;
  topInset?: number;
  onChangeStop?: () => void;
  onCancel: () => void;
}

export function AlightAlertStatusCard({
  variant,
  routeShortName,
  progress,
  gpsError = null,
  topInset = 0,
  onChangeStop,
  onCancel,
}: AlightAlertStatusCardProps) {
  const theme = useTheme();

  const tone = useMemo(() => {
    switch (progress.stage) {
      case 'arrived':
        return { fg: theme.traffic.fluid, bg: theme.traffic.fluidSoft };
      case 'imminent':
        return { fg: theme.traffic.intense, bg: theme.traffic.intenseSoft };
      case 'approaching':
      case 'off_route':
        return { fg: theme.traffic.moderate, bg: theme.traffic.moderateSoft };
      case 'monitoring':
        return { fg: theme.accent.primary, bg: theme.accent.primarySoft };
    }
  }, [progress.stage, theme]);

  const progressRatio = Math.max(0.05, Math.min(1, progress.progressPercent / 100));

  const styles = useMemo(
    () =>
      StyleSheet.create({
        embeddedContainer: {
          marginTop: spacing.xs,
          padding: spacing.sm + 2,
          borderRadius: radii.md,
          backgroundColor: theme.surface.subtle,
          borderWidth: 1,
          borderColor: tone.fg,
          gap: spacing.xs + 2,
        },
        floatingContainer: {
          position: 'absolute',
          top: Math.max(topInset, spacing.sm) + 64,
          left: spacing.lg,
          right: spacing.lg,
          padding: spacing.md,
          borderRadius: radii.lg,
          backgroundColor: theme.surface.card,
          borderWidth: 1.5,
          borderColor: tone.fg,
          gap: spacing.xs + 2,
          zIndex: 28,
          ...elevation.hud,
        },
        topRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        },
        titleRow: {
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs + 2,
        },
        stopTitle: {
          flex: 1,
          fontSize: typography.sizes.body,
          fontWeight: '800',
          color: theme.surface.textPrimary,
        },
        stageBadge: {
          paddingHorizontal: spacing.sm,
          paddingVertical: 3,
          borderRadius: radii.pill,
          backgroundColor: tone.bg,
        },
        stageText: {
          fontSize: typography.sizes.caption,
          fontWeight: '800',
          color: tone.fg,
        },
        metricsRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        },
        remainingText: {
          fontSize: typography.sizes.subtitle,
          fontWeight: '800',
          color: theme.surface.textPrimary,
          ...typography.tabularNums,
        },
        offlineTag: {
          fontSize: typography.sizes.caption,
          fontWeight: '600',
          color: theme.surface.textSecondary,
        },
        progressTrack: {
          height: 6,
          borderRadius: radii.pill,
          backgroundColor: theme.surface.border,
          overflow: 'hidden',
        },
        progressFill: {
          width: `${Math.round(progressRatio * 100)}%`,
          height: '100%',
          borderRadius: radii.pill,
          backgroundColor: tone.fg,
        },
        errorRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
        },
        errorText: {
          flex: 1,
          fontSize: typography.sizes.caption,
          fontWeight: '600',
          color: theme.traffic.intense,
        },
        actionsRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: spacing.sm,
        },
        actionBtn: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: variant === 'floating' ? touchTargetMin - 6 : touchTargetMin - 10,
          paddingHorizontal: spacing.md,
          borderRadius: radii.pill,
          borderWidth: 1,
          borderColor: theme.surface.border,
          backgroundColor: theme.surface.card,
          gap: spacing.xs,
        },
        cancelBtn: {
          borderColor: theme.traffic.intense,
          backgroundColor: theme.traffic.intenseSoft,
        },
        actionText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        cancelText: {
          color: theme.traffic.intense,
        },
      }),
    [progressRatio, theme, tone.bg, tone.fg, topInset, variant]
  );

  const isWarning = progress.stage === 'off_route';

  return (
    <View
      testID={variant === 'floating' ? 'alight-alert-banner' : 'alight-alert-active-card'}
      style={variant === 'floating' ? styles.floatingContainer : styles.embeddedContainer}
    >
      <View style={styles.topRow}>
        <View style={styles.titleRow}>
          {isWarning ? (
            <AlertTriangle size={16} color={tone.fg} />
          ) : (
            <BellRing size={16} color={tone.fg} />
          )}
          <Text style={styles.stopTitle} numberOfLines={1} testID="alight-alert-target-stop">
            {variant === 'floating'
              ? `L${routeShortName} · ${progress.targetStop.stopName}`
              : `Descer em ${progress.targetStop.stopName}`}
          </Text>
        </View>

        <View style={styles.stageBadge} testID="alight-alert-stage-badge">
          <Text style={styles.stageText}>{formatAlightStageLabel(progress.stage)}</Text>
        </View>
      </View>

      <View style={styles.metricsRow}>
        <Text style={styles.remainingText} testID="alight-alert-remaining">
          {formatAlightStopsRemaining(progress.stopsRemaining)} ·{' '}
          {formatAlightDistance(progress.distanceRemainingMeters)}
        </Text>
        <Text style={styles.offlineTag}>GPS offline</Text>
      </View>

      <View style={styles.progressTrack} testID="alight-alert-progress">
        <View style={styles.progressFill} />
      </View>

      {gpsError ? (
        <View style={styles.errorRow} testID="alight-alert-error">
          <MapPin size={14} color={theme.traffic.intense} />
          <Text style={styles.errorText}>{gpsError}</Text>
        </View>
      ) : null}

      <View style={styles.actionsRow}>
        {onChangeStop ? (
          <Pressable accessibilityRole="button"
            testID="alight-alert-change-stop-button"
            style={styles.actionBtn}
            onPress={onChangeStop}
          >
            <RefreshCw size={13} color={theme.surface.textPrimary} />
            <Text style={styles.actionText}>Trocar</Text>
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button"
          testID="alight-alert-cancel-button"
          style={[styles.actionBtn, styles.cancelBtn]}
          onPress={onCancel}
        >
          <X size={13} color={theme.traffic.intense} />
          <Text style={[styles.actionText, styles.cancelText]}>Cancelar alerta</Text>
        </Pressable>
      </View>
    </View>
  );
}
