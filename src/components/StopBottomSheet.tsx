import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { CalendarClock, Flag, Star, X } from 'lucide-react-native';

import type { DayType } from '@/domain/gtfs/dayType';
import type { Arrival, Route, ScheduleEntry, Stop } from '@/domain/models/transit';
import { radii, spacing, touchTargetMin, typography } from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

import { resolveAppMetadata } from './about/aboutData';
import { ArrivalCard } from './ArrivalCard';
import { LineFilterChips } from './LineFilterChips';
import { DayTypeChips } from './schedule/DayTypeChips';
import { FullScheduleGrid } from './schedule/FullScheduleGrid';
import { triggerLightHaptic } from './mainMap/haptics';
import { buildStopFeedbackUrl } from './stopSheet/stopFeedback';
import {
  StopPassThroughFilter,
  type StopPassThroughFilterProps,
} from './stopSheet/StopPassThroughFilter';

export interface StopBottomSheetProps {
  stop: Stop | null;
  routes: Route[];
  arrivals: Arrival[];
  fullSchedule: ScheduleEntry[];
  isLoading: boolean;
  isFocusModeActive: boolean;
  isFavoriteStop: boolean;
  favoriteRouteIds: string[];
  selectedRouteId: string | null;
  onlyFavorites: boolean;
  showFullSchedule: boolean;
  scheduleDayType?: DayType;
  dbVersion?: string;
  feedbackUrl?: string;
  onOpenUrl?: (url: string) => void | Promise<void>;
  onSelectRoute: (routeId: string | null) => void;
  onToggleOnlyFavorites: () => void;
  onToggleFullSchedule: () => void;
  onSelectScheduleDayType?: (dayType: DayType) => void;
  onToggleFavoriteStop: (stopId: string) => void;
  onToggleFavoriteRoute: (routeId: string) => void;
  onTrackBus: (arrival: Arrival) => void;
  onClose: () => void;
  /** Abre a Ficha da Linha (toque no código da linha). */
  onOpenLineDetails?: (route: Pick<Route, 'routeId' | 'routeShortName' | 'routeLongName'>, directionId?: number) => void;
  /** Filtro "Passa por..." (omitido = recurso oculto). */
  passThrough?: Omit<StopPassThroughFilterProps, 'onOpenLineDetails'>;
}

export function StopBottomSheet({
  stop,
  routes,
  arrivals,
  fullSchedule,
  isLoading,
  isFocusModeActive,
  isFavoriteStop,
  favoriteRouteIds,
  selectedRouteId,
  onlyFavorites,
  showFullSchedule,
  scheduleDayType = 'today',
  dbVersion: dbVersionOverride,
  feedbackUrl,
  onOpenUrl,
  onSelectRoute,
  onToggleOnlyFavorites,
  onToggleFullSchedule,
  onSelectScheduleDayType,
  onToggleFavoriteStop,
  onToggleFavoriteRoute,
  onTrackBus,
  onClose,
  onOpenLineDetails,
  passThrough,
}: StopBottomSheetProps) {
  const theme = useTheme();
  const sheetRef = useRef<BottomSheet>(null);
  const [quickFilterState, setQuickFilterState] = useState({ stopId: '', text: '' });
  const quickFilterText =
    quickFilterState.stopId === (stop?.stopId ?? '') ? quickFilterState.text : '';
  const setQuickFilterText = (text: string) =>
    setQuickFilterState({ stopId: stop?.stopId ?? '', text });
  const snapPoints = useMemo(() => ['20%', '52%', '88%'], []);

  const resolvedMetadata = useMemo(() => resolveAppMetadata(), []);
  const dbVersion = dbVersionOverride ?? resolvedMetadata.dbVersion;
  const selectedRouteShortName = useMemo(
    () =>
      selectedRouteId
        ? (routes.find((r) => r.routeId === selectedRouteId)?.routeShortName ?? null)
        : null,
    [routes, selectedRouteId]
  );

  const handleReportProblem = useCallback(() => {
    if (!stop) {
      return;
    }
    triggerLightHaptic();
    const url = buildStopFeedbackUrl(
      {
        stopId: stop.stopId,
        stopName: stop.stopName,
        stopCode: stop.stopCode,
        dbVersion,
        routeShortName: selectedRouteShortName,
      },
      feedbackUrl !== undefined ? { feedbackUrl } : undefined
    );
    const result = onOpenUrl ? onOpenUrl(url) : Linking.openURL(url);
    void Promise.resolve(result).catch(() => undefined);
  }, [dbVersion, feedbackUrl, onOpenUrl, selectedRouteShortName, stop]);

  useEffect(() => {
    if (!stop) {
      return;
    }
    if (isFocusModeActive) {
      sheetRef.current?.snapToIndex(0);
    } else {
      sheetRef.current?.snapToIndex(1);
    }
  }, [stop, isFocusModeActive]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        sheetBackground: {
          backgroundColor: theme.surface.card,
          borderTopLeftRadius: radii.lg,
          borderTopRightRadius: radii.lg,
          borderTopWidth: 1,
          borderColor: theme.surface.border,
        },
        handleIndicator: {
          backgroundColor: theme.surface.textMuted,
          width: 40,
        },
        header: {
          paddingHorizontal: spacing.lg,
          paddingBottom: spacing.sm,
          borderBottomWidth: 1,
          borderBottomColor: theme.surface.border,
          gap: spacing.xs,
        },
        headerTop: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        },
        titleCol: {
          flex: 1,
          gap: 4,
        },
        titleRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
        },
        title: {
          fontSize: typography.sizes.title,
          fontWeight: '800',
          color: theme.surface.textPrimary,
          flexShrink: 1,
        },
        categoryBadge: {
          paddingHorizontal: spacing.sm,
          paddingVertical: 2,
          borderRadius: radii.sm,
        },
        categoryBadgeText: {
          fontSize: typography.sizes.caption,
          fontWeight: '800',
        },
        stopCode: {
          fontSize: typography.sizes.caption,
          color: theme.surface.textSecondary,
        },
        headerActions: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
        },
        iconBtn: {
          width: touchTargetMin - 4,
          height: touchTargetMin - 4,
          borderRadius: radii.pill,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.surface.subtle,
        },
        bodyContent: {
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.md,
          paddingBottom: spacing.xl * 2,
          gap: spacing.md,
        },
        scheduleToggleRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        },
        sectionTitle: {
          fontSize: typography.sizes.subtitle,
          fontWeight: '700',
          color: theme.surface.textPrimary,
        },
        scheduleToggleBtn: {
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: 36,
          paddingHorizontal: spacing.md,
          borderRadius: radii.pill,
          backgroundColor: showFullSchedule ? theme.accent.primary : theme.surface.subtle,
          gap: spacing.xs,
        },
        scheduleToggleText: {
          fontSize: typography.sizes.caption,
          fontWeight: '700',
          color: showFullSchedule ? theme.accent.primaryText : theme.surface.textPrimary,
        },
        emptyBox: {
          backgroundColor: theme.surface.subtle,
          borderRadius: radii.md,
          padding: spacing.lg,
          alignItems: 'center',
          gap: spacing.sm,
        },
        emptyText: {
          fontSize: typography.sizes.body,
          color: theme.surface.textSecondary,
          textAlign: 'center',
        },
        feedbackFooter: {
          marginTop: spacing.xs,
          paddingTop: spacing.sm,
          borderTopWidth: 1,
          borderTopColor: theme.surface.border,
          alignItems: 'center',
        },
        feedbackButton: {
          minHeight: touchTargetMin,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.xs,
          paddingHorizontal: spacing.md,
          borderRadius: radii.pill,
        },
        feedbackButtonPressed: {
          opacity: 0.7,
          backgroundColor: theme.surface.subtle,
        },
        feedbackButtonText: {
          fontSize: typography.sizes.caption,
          fontWeight: '600',
          color: theme.surface.textSecondary,
        },
      }),
    [showFullSchedule, theme]
  );

  if (!stop) {
    return null;
  }

  const visibleRoutes = routes.filter((r) => {
    const q = quickFilterText.trim().toLowerCase();
    if (!q) return true;
    return (
      r.routeShortName.toLowerCase().includes(q) ||
      r.routeLongName.toLowerCase().includes(q)
    );
  });

  const filteredArrivals = arrivals.filter((a) => {
    if (selectedRouteId && a.routeId !== selectedRouteId) return false;
    if (onlyFavorites && !favoriteRouteIds.includes(a.routeId)) return false;
    const q = quickFilterText.trim().toLowerCase();
    if (q) {
      return (
        a.routeShortName.toLowerCase().includes(q) ||
        a.routeLongName.toLowerCase().includes(q) ||
        a.tripHeadsign.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const catBadgeBg =
    stop.stopCategory === 'ti'
      ? theme.stopCategory.tiSoft
      : stop.stopCategory === 'brt'
        ? theme.stopCategory.brtSoft
        : theme.stopCategory.stopSoft;
  const catBadgeFg =
    stop.stopCategory === 'ti'
      ? theme.stopCategory.ti
      : stop.stopCategory === 'brt'
        ? theme.stopCategory.brt
        : theme.stopCategory.stop;
  const catLabel =
    stop.stopCategory === 'ti' ? 'TI' : stop.stopCategory === 'brt' ? 'BRT' : 'Parada';

  const passThroughActive = passThrough?.destination != null;
  const activeRouteForSchedule =
    routes.find((r) => r.routeId === selectedRouteId) ?? routes[0] ?? null;

  return (
    <BottomSheet
      ref={sheetRef}
      index={isFocusModeActive ? 0 : 1}
      snapPoints={snapPoints}
      enablePanDownToClose
      onClose={onClose}
      backgroundStyle={styles.sheetBackground}
      handleIndicatorStyle={styles.handleIndicator}
    >
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <View style={styles.titleCol}>
            <View style={styles.titleRow}>
              <Text testID="stop-sheet-title" style={styles.title} numberOfLines={2}>
                {stop.stopName}
              </Text>
              <View
                testID="stop-sheet-category-badge"
                style={[styles.categoryBadge, { backgroundColor: catBadgeBg }]}
              >
                <Text style={[styles.categoryBadgeText, { color: catBadgeFg }]}>{catLabel}</Text>
              </View>
            </View>
            {stop.stopCode ? (
              <Text style={styles.stopCode}>Código {stop.stopCode}</Text>
            ) : null}
          </View>

          <View style={styles.headerActions}>
            <Pressable accessibilityRole="button"
              testID="stop-favorite-button"
              style={styles.iconBtn}
              onPress={() => onToggleFavoriteStop(stop.stopId)}
              accessibilityLabel="Favoritar parada"
            >
              <Star
                size={20}
                color={isFavoriteStop ? theme.favorite.active : theme.favorite.inactive}
                fill={isFavoriteStop ? theme.favorite.active : 'transparent'}
              />
            </Pressable>

            <Pressable accessibilityRole="button"
              testID="stop-sheet-close-button"
              style={styles.iconBtn}
              onPress={onClose}
              accessibilityLabel="Fechar painel da parada"
            >
              <X size={20} color={theme.surface.textPrimary} />
            </Pressable>
          </View>
        </View>

        <LineFilterChips
          routes={visibleRoutes}
          selectedRouteId={selectedRouteId}
          onlyFavorites={onlyFavorites}
          quickFilterText={quickFilterText}
          onSelectRoute={onSelectRoute}
          onToggleOnlyFavorites={onToggleOnlyFavorites}
          onChangeQuickFilterText={setQuickFilterText}
        />
      </View>

      <BottomSheetScrollView contentContainerStyle={styles.bodyContent}>
        {passThrough ? (
          <StopPassThroughFilter
            {...passThrough}
            onOpenLineDetails={
              onOpenLineDetails
                ? (line) =>
                    onOpenLineDetails(
                      {
                        routeId: line.routeId,
                        routeShortName: line.routeShortName,
                        routeLongName: line.routeLongName,
                      },
                      line.directionId
                    )
                : undefined
            }
          />
        ) : null}

        {passThroughActive ? null : (
          <>
          <View style={styles.scheduleToggleRow}>
            <Text style={styles.sectionTitle}>
              {showFullSchedule && activeRouteForSchedule
                ? `Grade completa · ${activeRouteForSchedule.routeShortName}`
                : 'Próximas chegadas'}
            </Text>

            {activeRouteForSchedule ? (
              <Pressable accessibilityRole="button"
                testID="full-schedule-toggle"
                style={styles.scheduleToggleBtn}
                onPress={onToggleFullSchedule}
              >
                <CalendarClock
                  size={15}
                  color={showFullSchedule ? theme.accent.primaryText : theme.surface.textPrimary}
                />
                <Text style={styles.scheduleToggleText}>
                  {showFullSchedule ? 'Ver próximas' : 'Grade completa'}
                </Text>
              </Pressable>
            ) : null}
          </View>

          {showFullSchedule && activeRouteForSchedule && onSelectScheduleDayType ? (
            <DayTypeChips
              testIdPrefix="schedule"
              value={scheduleDayType}
              onSelect={onSelectScheduleDayType}
            />
          ) : null}

          {isLoading ? (
            <ActivityIndicator size="small" color={theme.accent.primary} />
          ) : showFullSchedule ? (
            <FullScheduleGrid entries={fullSchedule} dayType={scheduleDayType} />
          ) : filteredArrivals.length === 0 ? (
            <View style={styles.emptyBox} testID="arrivals-empty-state">
              <Text style={styles.emptyText}>
                Sem partidas previstas nos próximos 90 min para o filtro selecionado.
              </Text>
            </View>
          ) : (
            (() => {
              const seenByRoute = new Map<string, number>();
              return filteredArrivals.map((arrival) => {
                const count = seenByRoute.get(arrival.routeShortName) ?? 0;
                seenByRoute.set(arrival.routeShortName, count + 1);
                const suffix = count === 0 ? '' : `-${count}`;
                return (
                  <ArrivalCard
                    key={`${arrival.tripId}-${arrival.stopSequence}`}
                    arrival={arrival}
                    isFavoriteRoute={favoriteRouteIds.includes(arrival.routeId)}
                    testIdSuffix={suffix}
                    onToggleFavoriteRoute={onToggleFavoriteRoute}
                    onTrackBus={onTrackBus}
                    onOpenLineDetails={
                      onOpenLineDetails
                        ? (a) =>
                            onOpenLineDetails(
                              {
                                routeId: a.routeId,
                                routeShortName: a.routeShortName,
                                routeLongName: a.routeLongName,
                              },
                              a.directionId
                            )
                        : undefined
                    }
                  />
                );
              });
            })()
          )}
          </>
        )}

        <View style={styles.feedbackFooter}>
          <Pressable
            testID="stop-report-problem-button"
            accessibilityRole="button"
            accessibilityLabel="Reportar problema na parada ou horário"
            onPress={handleReportProblem}
            style={({ pressed }) => [
              styles.feedbackButton,
              pressed && styles.feedbackButtonPressed,
            ]}
          >
            <Flag size={14} color={theme.surface.textSecondary} />
            <Text style={styles.feedbackButtonText}>
              Reportar problema na parada/horário
            </Text>
          </Pressable>
        </View>
      </BottomSheetScrollView>
    </BottomSheet>
  );
}
