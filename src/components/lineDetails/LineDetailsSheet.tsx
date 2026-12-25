import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { X } from 'lucide-react-native';

import { cleanStopNameForDirection } from '@/domain/gtfs/directionLabel';
import { summarizeLineService } from '@/domain/lineDetails/headway';
import { buildStopProgress } from '@/domain/lineDetails/stopProgress';
import {
  HEADWAY_DAY_TYPES,
  type HeadwayDayType,
  type LineDetailsData,
} from '@/domain/lineDetails/types';
import { elevation, radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { DayTypeChips } from '../schedule/DayTypeChips';
import { LineHeadwaySummary } from './LineHeadwaySummary';
import { LineStopList } from './LineStopList';

interface LineDetailsSheetProps {
  visible: boolean;
  routeShortName: string;
  routeLongName: string;
  details: LineDetailsData | null;
  isLoading: boolean;
  hasError?: boolean;
  topInset: number;
  onSelectDirection: (directionId: number) => void;
  onClose: () => void;
}

export function LineDetailsSheet({
  visible,
  routeShortName,
  routeLongName,
  details,
  isLoading,
  hasError = false,
  topInset,
  onSelectDirection,
  onClose,
}: LineDetailsSheetProps) {
  const theme = useTheme();
  const [dayType, setDayType] = useState<HeadwayDayType>('weekday');

  const stopProgress = useMemo(() => buildStopProgress(details?.stops ?? []), [details]);
  const summary = useMemo(
    () => summarizeLineService(details?.departuresByDayType[dayType] ?? []),
    [details, dayType]
  );

  const styles = useMemo(
    () =>
      StyleSheet.create({
        panel: {
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          top: topInset + spacing.xl,
          zIndex: 40,
          backgroundColor: theme.surface.card,
          borderTopLeftRadius: radii.lg,
          borderTopRightRadius: radii.lg,
          borderTopWidth: 1,
          borderColor: theme.surface.border,
          ...elevation.floating,
        },
        header: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          padding: spacing.lg,
          borderBottomWidth: 1,
          borderBottomColor: theme.surface.border,
        },
        lineBadge: {
          minWidth: 56,
          paddingHorizontal: spacing.sm,
          paddingVertical: spacing.xs + 2,
          borderRadius: radii.sm,
          backgroundColor: theme.lineBadge.defaultBg,
          alignItems: 'center',
        },
        lineBadgeText: {
          color: theme.lineBadge.defaultText,
          fontSize: typography.sizes.subtitle,
          fontWeight: '800',
          ...typography.tabularNums,
        },
        titleCol: { flex: 1, gap: 2 },
        title: {
          fontSize: typography.sizes.subtitle,
          fontWeight: '800',
          color: theme.surface.textPrimary,
        },
        subtitle: { fontSize: typography.sizes.caption, color: theme.surface.textSecondary },
        closeBtn: {
          width: touchTargetMin,
          height: touchTargetMin,
          borderRadius: radii.pill,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.surface.subtle,
        },
        content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xl * 2 },
        tabs: { flexDirection: 'row', gap: spacing.sm },
        tab: {
          flex: 1,
          minHeight: touchTargetMin,
          borderRadius: radii.pill,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.surface.subtle,
          borderWidth: 1,
          borderColor: theme.surface.border,
        },
        tabActive: { backgroundColor: theme.accent.primary, borderColor: theme.accent.primary },
        tabText: {
          fontSize: typography.sizes.body,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        tabTextActive: { color: theme.accent.primaryText },
        sectionTitle: {
          fontSize: typography.sizes.subtitle,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        message: { fontSize: typography.sizes.body, color: theme.surface.textSecondary },
      }),
    [theme, topInset]
  );

  if (!visible) {
    return null;
  }

  const firstStop = details?.stops[0];
  const lastStop = details?.stops[details.stops.length - 1];
  const directionLabel =
    firstStop && lastStop
      ? `${cleanStopNameForDirection(firstStop.stopName)} → ${cleanStopNameForDirection(lastStop.stopName)}`
      : routeLongName;

  return (
    <View style={styles.panel} testID="line-details-sheet">
      <View style={styles.header}>
        <View style={styles.lineBadge}>
          <Text style={styles.lineBadgeText} testID="line-details-badge">
            {routeShortName}
          </Text>
        </View>
        <View style={styles.titleCol}>
          <Text style={styles.title} numberOfLines={2} testID="line-details-title">
            {routeLongName}
          </Text>
          <Text style={styles.subtitle} numberOfLines={2} testID="line-details-direction-label">
            {directionLabel}
          </Text>
        </View>
        <Pressable
          testID="line-details-close-button"
          style={styles.closeBtn}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Fechar ficha da linha"
        >
          <X size={20} color={theme.surface.textPrimary} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {details && details.directions.length > 1 ? (
          <View style={styles.tabs}>
            {details.directions.map((dir) => {
              const selected = dir.directionId === details.directionId;
              return (
                <Pressable
                  key={dir.directionId}
                  testID={`line-direction-tab-${dir.directionId}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${dir.directionTag}, sentido ${dir.headsign}`}
                  style={[styles.tab, selected && styles.tabActive]}
                  onPress={() => onSelectDirection(dir.directionId)}
                >
                  <Text style={[styles.tabText, selected && styles.tabTextActive]}>
                    {dir.directionTag}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {isLoading ? (
          <ActivityIndicator
            size="small"
            color={theme.accent.primary}
            testID="line-details-loading"
          />
        ) : hasError || !details ? (
          <Text style={styles.message} testID="line-details-error">
            Não foi possível carregar os dados desta linha.
          </Text>
        ) : (
          <>
            <Text style={styles.sectionTitle}>Frequência</Text>
            <DayTypeChips
              testIdPrefix="line-details"
              value={dayType}
              options={HEADWAY_DAY_TYPES}
              onSelect={(next) => setDayType(next as HeadwayDayType)}
            />
            <LineHeadwaySummary summary={summary} />
            <Text style={styles.sectionTitle}>Paradas ({stopProgress.length})</Text>
            {stopProgress.length === 0 ? (
              <Text style={styles.message}>Sem paradas cadastradas para este sentido.</Text>
            ) : (
              <LineStopList stops={stopProgress} />
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}
